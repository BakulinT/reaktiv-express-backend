import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { rateLimitedError, serviceUnavailableError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  redis: Redis | null;
  logger: Logger;
}

/**
 * `RedisStore` при инициализации сразу загружает Lua-скрипты (`SCRIPT LOAD`).
 * Redis-клиент работает в режиме fast-fail (`enableOfflineQueue: false`), поэтому
 * на старте, пока соединение еще не установлено, эта команда отклоняется — и
 * express-rate-limit логирует ошибку инициализации. Ошибка не фатальна: store
 * перезагружает скрипты лениво при первом ответе NOSCRIPT. Гасим ее, чтобы не
 * «шуметь» при запуске, когда Redis временно недоступен.
 */
class ResilientRedisStore extends RedisStore {
  override async init(options: Parameters<RedisStore['init']>[0]): Promise<void> {
    try {
      await super.init(options);
    } catch {
      // Redis недоступен на старте — скрипты загрузятся при первом запросе.
    }
  }
}

/**
 * Rate limiting для endpoint поиска. В production использует общий Redis-store,
 * в локальной среде — встроенный in-memory store.
 *
 * При недоступности хранилища лимитов защита не отключается незаметно:
 * запрос завершается 503 (безопасный режим).
 */
export function createSearchRateLimiter(options: RateLimiterOptions): RequestHandler {
  const store = options.redis
    ? new ResilientRedisStore({
        prefix: 'rl:reagents:',
        sendCommand: (...args: string[]) =>
          options.redis!.call(...(args as [string, ...string[]])) as Promise<never>
      })
    : undefined;

  const limiter = rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    passOnStoreError: false,
    ...(store ? { store } : {}),
    handler: (_req, _res, next) => {
      next(rateLimitedError());
    }
  });

  return (req, res, next) => {
    Promise.resolve(limiter(req, res, next)).catch((error: unknown) => {
      if (isValidationError(error)) {
        next(error);
        return;
      }
      options.logger.error(
        { reason: error instanceof Error ? error.message : String(error) },
        'rate-limit: хранилище лимитов недоступно'
      );
      next(
        serviceUnavailableError(
          'Сервис ограничения запросов временно недоступен. Повторите попытку позже.',
          error
        )
      );
    });
  };
}

/** Внутренние ошибки валидации express-rate-limit пропускаем как есть. */
function isValidationError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    (error as { code: string }).code.startsWith('ERR_ERL')
  );
}
