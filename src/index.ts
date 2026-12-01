import type { Server } from 'node:http';
import type { Redis } from 'ioredis';
import { RedisCacheStore } from './cache/redis.js';
import { MemoryCacheStore, type CacheStore } from './cache/types.js';
import { loadConfig, ConfigError, type AppConfig } from './config/env.js';
import { createApp } from './http/app.js';
import { createSearchRateLimiter } from './http/rateLimit.js';
import { KimiClient } from './kimi/client.js';
import { createLogger, type Logger } from './lib/logger.js';
import { createRedisClient } from './redis/client.js';
import { ReagentSearchService } from './search/service.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

interface Runtime {
  server: Server;
  redis: Redis | null;
  logger: Logger;
}

/** Точка входа: читает конфигурацию, собирает зависимости и запускает HTTP-сервер. */
async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger({
    level: config.logLevel,
    pretty: config.nodeEnv === 'development'
  });

  const redis = config.cache.redisUrl ? createRedisClient(config.cache.redisUrl, logger) : null;
  const cache = createCacheStore(config, redis);

  const kimi = new KimiClient({ ...config.kimi, logger });
  const searchService = new ReagentSearchService({
    kimi,
    cache,
    cacheEnabled: config.cache.enabled,
    ttlSeconds: config.cache.ttlSeconds,
    negativeTtlSeconds: config.cache.negativeTtlSeconds,
    model: config.kimi.model,
    responseFormat: config.kimi.responseFormat,
    logger
  });

  const rateLimiter = createSearchRateLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    redis,
    logger
  });

  const app = createApp({ config, logger, searchService, cache, rateLimiter });

  const server = app.listen(config.port, () => {
    logger.info(
      {
        port: config.port,
        nodeEnv: config.nodeEnv,
        cache: cache.kind,
        rateLimit: redis ? 'redis' : 'memory',
        model: config.kimi.model
      },
      'сервер запущен'
    );
  });

  registerShutdown({ server, redis, logger });
}

/**
 * Выбирает реализацию кэша: Redis при наличии REDIS_URL, иначе — in-memory
 * (один экземпляр приложения). Health-endpoint использует ее для проверки готовности.
 */
function createCacheStore(config: AppConfig, redis: Redis | null): CacheStore {
  if (config.cache.enabled && redis) {
    return new RedisCacheStore(redis);
  }
  return new MemoryCacheStore();
}

/** Корректно останавливает сервер и освобождает соединения по сигналам ОС. */
function registerShutdown(runtime: Runtime): void {
  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    runtime.logger.info({ signal }, 'получен сигнал завершения, останавливаем сервер');

    const timer = setTimeout(() => {
      runtime.logger.error('таймаут graceful shutdown, принудительное завершение');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();

    runtime.server.close((closeError) => {
      if (closeError) {
        runtime.logger.error({ reason: closeError.message }, 'ошибка остановки HTTP-сервера');
      }
      void finalize(runtime)
        .then(() => {
          runtime.logger.info('сервер остановлен');
          process.exit(closeError ? 1 : 0);
        })
        .catch((error: unknown) => {
          runtime.logger.error(
            { reason: error instanceof Error ? error.message : String(error) },
            'ошибка освобождения ресурсов'
          );
          process.exit(1);
        });
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason: unknown) => {
    runtime.logger.error(
      { reason: reason instanceof Error ? reason.message : String(reason) },
      'необработанное отклонение промиса'
    );
  });
  process.on('uncaughtException', (error: Error) => {
    runtime.logger.error({ reason: error.message }, 'необработанное исключение, завершаем процесс');
    process.exit(1);
  });
}

async function finalize(runtime: Runtime): Promise<void> {
  if (runtime.redis) {
    await runtime.redis.quit();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof ConfigError) {
    // Ошибка конфигурации — выводим понятный текст без секретов.
    process.stderr.write(`${message}\n`);
  } else {
    process.stderr.write(`Не удалось запустить приложение: ${message}\n`);
  }
  process.exit(1);
});
