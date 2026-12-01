import type { Redis } from 'ioredis';
import type { CacheStore } from './types.js';

const PING_TIMEOUT_MS = 1000;

/** Кэш на общем Redis-клиенте (production, несколько экземпляров приложения). */
export class RedisCacheStore implements CacheStore {
  readonly kind = 'redis' as const;

  constructor(private readonly client: Redis) {}

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async isReady(): Promise<boolean> {
    try {
      await withTimeout(this.client.ping(), PING_TIMEOUT_MS);
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    // Соединение закрывается в владельце клиента (bootstrap), здесь — no-op.
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      })
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
