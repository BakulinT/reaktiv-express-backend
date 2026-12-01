import { Redis } from 'ioredis';
import type { Logger } from '../lib/logger.js';

/**
 * Создает Redis-клиент с быстрым отказом при недоступности.
 * `enableOfflineQueue: false` гарантирует, что команды не «висят» в очереди,
 * а сразу отклоняются — это позволяет безопасно деградировать.
 */
export function createRedisClient(url: string, logger: Logger): Redis {
  const client = new Redis(url, {
    lazyConnect: false,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (times) => Math.min(times * 200, 2000)
  });

  client.on('error', (error: Error) => {
    logger.warn({ reason: error.message }, 'redis: ошибка соединения');
  });

  return client;
}
