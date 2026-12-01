/** Абстракция кэша. Реализации: Redis (production) и in-memory (тесты/локально). */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** true, если хранилище доступно. */
  isReady(): Promise<boolean>;
  close(): Promise<void>;
  /** Человекочитаемое имя реализации для логов/health. */
  readonly kind: 'redis' | 'memory';
}

/** Небольшая обертка над Map с TTL. Для одного экземпляра и тестов. */
export class MemoryCacheStore implements CacheStore {
  readonly kind = 'memory' as const;
  private readonly items = new Map<string, { value: string; expiresAt: number }>();

  async get(key: string): Promise<string | null> {
    const entry = this.items.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.items.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.items.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async isReady(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.items.clear();
  }
}
