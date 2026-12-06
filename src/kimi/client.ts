import { Semaphore } from '../lib/semaphore.js';
import { upstreamError, upstreamTimeoutError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { buildKimiMessages } from './prompt.js';
import {
  parsePackagingClassResponse,
  PACKAGING_JSON_SCHEMA,
  type PackagingClass
} from './response.js';

/** Внутренняя ошибка, сигнализирующая о временном сбое (можно повторить запрос). */
class RetryableKimiError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'RetryableKimiError';
  }
}

/** Верхняя граница ожидания по Retry-After, чтобы запрос не «висел» слишком долго. */
const MAX_RETRY_AFTER_MS = 15_000;
const BACKOFF_BASE_MS = 300;
const BACKOFF_CAP_MS = 5_000;

export interface KimiClientOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  temperature: number;
  timeoutMs: number;
  maxRetries: number;
  maxConcurrency: number;
  responseFormat: 'json_schema' | 'json_object';
  maxCompletionTokens: number;
  logger: Logger;
  /** Позволяет подменить HTTP-клиент в тестах. */
  fetchImpl?: typeof fetch;
}

/**
 * Клиент Kimi API (OpenAI-совместимый endpoint `/chat/completions`).
 *
 * Обеспечивает: конечный таймаут через AbortController, ограниченные повторные
 * попытки с backoff+jitter для временных ошибок, ограничение параллелизма,
 * строгую проверку и нормализацию ответа.
 */
export class KimiClient {
  private readonly semaphore: Semaphore;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: KimiClientOptions) {
    this.semaphore = new Semaphore(options.maxConcurrency);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  /**
   * Определяет единую рекомендуемую группу упаковки для переданного списка реактивов.
   * Бросает {@link AppError} при ошибках провайдера/формата.
   */
  async findPackagingClass(reagents: string): Promise<PackagingClass> {
    return this.semaphore.run(() => this.requestWithRetries(reagents));
  }

  private async requestWithRetries(reagents: string): Promise<PackagingClass> {
    const { maxRetries, logger } = this.options;
    let attempt = 0;

    for (;;) {
      try {
        return await this.performRequest(reagents);
      } catch (error) {
        if (!(error instanceof RetryableKimiError)) {
          throw error;
        }
        if (attempt >= maxRetries) {
          logger.error(
            { retryableAttempts: attempt + 1, reason: error.message },
            'kimi: повторные попытки исчерпаны'
          );
          throw upstreamError(error);
        }
        const delayMs = this.computeDelay(attempt, error.retryAfterMs);
        logger.warn(
          { attempt: attempt + 1, maxRetries, delayMs, reason: error.message },
          'kimi: временная ошибка, повтор запроса'
        );
        await sleep(delayMs);
        attempt += 1;
      }
    }
  }

  private computeDelay(attempt: number, retryAfterMs?: number): number {
    if (retryAfterMs !== undefined) {
      return Math.min(Math.max(retryAfterMs, 0), MAX_RETRY_AFTER_MS);
    }
    const exponential = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CAP_MS);
    const jitter = exponential * 0.3 * (Math.random() * 2 - 1);
    return Math.max(0, Math.round(exponential + jitter));
  }

  private async performRequest(reagents: string): Promise<PackagingClass> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs);

    try {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.options.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Authorization': `Bearer ${this.options.apiKey}`
          },
          body: JSON.stringify(this.buildRequestBody(reagents)),
          signal: controller.signal
        });
      } catch (error) {
        if (isAbortError(error)) {
          throw upstreamTimeoutError(error);
        }
        throw new RetryableKimiError('network-error');
      }

      if (response.status === 429) {
        await discardBody(response);
        throw new RetryableKimiError('http-429', parseRetryAfter(response.headers.get('retry-after')));
      }
      if (response.status >= 500) {
        await discardBody(response);
        throw new RetryableKimiError(
          `http-${response.status}`,
          parseRetryAfter(response.headers.get('retry-after'))
        );
      }
      if (!response.ok) {
        const body = await safeText(response);
        this.options.logger.error(
          { status: response.status, providerBody: truncate(body, 500) },
          'kimi: постоянная ошибка запроса'
        );
        throw upstreamError();
      }

      const payload = await this.readJson(response);
      const content = extractContent(payload);
      if (content === null) {
        throw upstreamError();
      }
      return parsePackagingClassResponse(content);
    } finally {
      clearTimeout(timer);
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch (error) {
      if (isAbortError(error)) {
        throw upstreamTimeoutError(error);
      }
      throw upstreamError(error);
    }
  }

  private buildRequestBody(reagents: string): Record<string, unknown> {
    const responseFormat =
      this.options.responseFormat === 'json_schema'
        ? { type: 'json_schema', json_schema: PACKAGING_JSON_SCHEMA }
        : { type: 'json_object' };

    return {
      model: this.options.model,
      messages: buildKimiMessages(reagents),
      temperature: this.options.temperature,
      response_format: responseFormat,
      max_completion_tokens: this.options.maxCompletionTokens,
      stream: false
    };
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

function extractContent(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }
  const message = (choices[0] as { message?: unknown } | undefined)?.message;
  if (typeof message !== 'object' || message === null) {
    return null;
  }
  const content = (message as { content?: unknown }).content;
  return typeof content === 'string' ? content : null;
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const date = Date.parse(value);
  if (!Number.isNaN(date)) {
    return Math.max(0, date - Date.now());
  }
  return undefined;
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    /* тело не требуется — игнорируем ошибку отмены */
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
