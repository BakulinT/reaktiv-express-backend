import type { Express } from 'express';
import { MemoryCacheStore, type CacheStore } from '../src/cache/types.js';
import { loadConfig, type AppConfig } from '../src/config/env.js';
import { createApp } from '../src/http/app.js';
import { createSearchRateLimiter } from '../src/http/rateLimit.js';
import { KimiClient } from '../src/kimi/client.js';
import { createLogger, type Logger } from '../src/lib/logger.js';
import { ReagentSearchService } from '../src/search/service.js';

const BASE_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  KIMI_API_KEY: 'test-api-key',
  LOG_LEVEL: 'silent'
};

/** Собирает валидный AppConfig для тестов, переопределяя отдельные переменные. */
export function buildConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({ ...BASE_ENV, ...overrides } as unknown as NodeJS.ProcessEnv);
}

export interface TestAppOptions {
  env?: Record<string, string>;
  fetchImpl?: typeof fetch;
  cache?: CacheStore;
  searchService?: ReagentSearchService;
}

export interface TestApp {
  app: Express;
  config: AppConfig;
  cache: CacheStore;
  logger: Logger;
}

/** Тестовое приложение с подмененным HTTP-клиентом Kimi и in-memory кэшем. */
export function createTestApp(options: TestAppOptions = {}): TestApp {
  const config = buildConfig(options.env);
  const logger = createLogger({ level: 'silent' });
  const cache = options.cache ?? new MemoryCacheStore();

  const searchService = options.searchService ?? createSearchService(config, cache, options.fetchImpl, logger);

  const rateLimiter = createSearchRateLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    redis: null,
    logger
  });

  const app = createApp({ config, logger, searchService, cache, rateLimiter });
  return { app, config, cache, logger };
}

function createSearchService(
  config: AppConfig,
  cache: CacheStore,
  fetchImpl: typeof fetch | undefined,
  logger: Logger
): ReagentSearchService {
  const kimi = new KimiClient({
    ...config.kimi,
    logger,
    ...(fetchImpl ? { fetchImpl } : {})
  });
  return new ReagentSearchService({
    kimi,
    cache,
    cacheEnabled: config.cache.enabled,
    ttlSeconds: config.cache.ttlSeconds,
    negativeTtlSeconds: config.cache.negativeTtlSeconds,
    model: config.kimi.model,
    responseFormat: config.kimi.responseFormat,
    logger
  });
}

export interface FetchStub {
  fetchImpl: typeof fetch;
  calls: () => number;
  urls: string[];
}

/** Фабрика ответа: каждый вызов создает новый Response с непрочитанным телом. */
export type ResponseFactory = () => Response;

/**
 * Подменяет fetch: возвращает заранее заданные ответы по порядку (последний
 * повторяется) и считает вызовы. Фабрики гарантируют свежее тело ответа на
 * каждый вызов, что важно при чтении/отмене тела клиентом.
 */
export function sequenceFetch(...responses: ResponseFactory[]): FetchStub {
  let index = 0;
  const urls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(typeof input === 'string' ? input : input.toString());
    const factory = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (!factory) {
      throw new Error('В заглушке fetch не задан ни один ответ');
    }
    return factory();
  }) as typeof fetch;

  return { fetchImpl, calls: () => index, urls };
}

/** fetch, который всегда завершается сетевой ошибкой. */
export function networkErrorFetch(message = 'network down'): typeof fetch {
  return (async () => {
    throw new TypeError(message);
  }) as typeof fetch;
}

/** fetch, который «висит» до срабатывания таймаута (AbortController). */
export function hangingFetch(): typeof fetch {
  return (async (_input: string | URL | Request, init?: RequestInit) => {
    return await new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        reject(error);
      });
    });
  }) as typeof fetch;
}

/** Успешный ответ Kimi со списком реактивов внутри content. */
export function kimiResponse(reagents: unknown): ResponseFactory {
  return kimiContentResponse(JSON.stringify({ reagents }));
}

/** Ответ Kimi с произвольным содержимым message.content. */
export function kimiContentResponse(content: string): ResponseFactory {
  return () =>
    new Response(
      JSON.stringify({
        id: 'chatcmpl-test',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
}

/** Ответ-ошибка от Kimi с заданным HTTP-статусом и опциональными заголовками. */
export function kimiErrorResponse(status: number, headers: Record<string, string> = {}): ResponseFactory {
  return () =>
    new Response(JSON.stringify({ error: { message: 'upstream failure', type: 'test_error' } }), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers }
    });
}
