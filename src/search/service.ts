import { createHash } from 'node:crypto';
import { SingleFlight } from '../cache/singleFlight.js';
import type { CacheStore } from '../cache/types.js';
import type { KimiClient } from '../kimi/client.js';
import type { Reagent } from '../kimi/response.js';
import type { Logger } from '../lib/logger.js';
import { normalizeSearchText } from '../lib/text.js';

const CACHE_KEY_PREFIX = 'reagents:v1';

export interface ReagentSearchServiceOptions {
  kimi: KimiClient;
  cache: CacheStore;
  cacheEnabled: boolean;
  ttlSeconds: number;
  negativeTtlSeconds: number;
  model: string;
  responseFormat: string;
  logger: Logger;
}

interface CachedPayload {
  items: Reagent[];
}

/**
 * Оркестратор поиска: кэш (hit/miss) → single-flight → Kimi → нормализация → запись в кэш.
 * Ошибки кэша не влияют на корректный результат Kimi.
 */
export class ReagentSearchService {
  private readonly singleFlight = new SingleFlight();

  constructor(private readonly options: ReagentSearchServiceOptions) {}

  async search(query: string): Promise<Reagent[]> {
    if (!this.options.cacheEnabled) {
      return this.options.kimi.findReagents(query);
    }

    const key = this.buildCacheKey(query);

    const cached = await this.readCache(key);
    if (cached !== null) {
      return cached;
    }

    return this.singleFlight.run(key, async () => {
      const secondLook = await this.readCache(key);
      if (secondLook !== null) {
        return secondLook;
      }

      const items = await this.options.kimi.findReagents(query);
      await this.writeCache(key, items);
      return items;
    });
  }

  private buildCacheKey(query: string): string {
    const normalized = normalizeSearchText(query);
    const hash = createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 32);
    return `${CACHE_KEY_PREFIX}:${this.options.model}:${this.options.responseFormat}:${hash}`;
  }

  private async readCache(key: string): Promise<Reagent[] | null> {
    try {
      const raw = await this.options.cache.get(key);
      if (raw === null) {
        this.options.logger.debug({ cache: 'miss' }, 'search: кэш не содержит результат');
        return null;
      }
      const payload = JSON.parse(raw) as CachedPayload;
      if (payload === null || !Array.isArray(payload.items)) {
        this.options.logger.warn({ cache: 'invalid' }, 'search: некорректное содержимое кэша, пропускаем');
        return null;
      }
      this.options.logger.debug(
        { cache: 'hit', resultCount: payload.items.length },
        'search: результат получен из кэша'
      );
      return payload.items;
    } catch (error) {
      this.options.logger.warn(
        { reason: errorMessage(error) },
        'search: ошибка чтения кэша, продолжаем без кэша'
      );
      return null;
    }
  }

  private async writeCache(key: string, items: Reagent[]): Promise<void> {
    try {
      const ttlSeconds = items.length > 0 ? this.options.ttlSeconds : this.options.negativeTtlSeconds;
      const payload: CachedPayload = { items };
      await this.options.cache.set(key, JSON.stringify(payload), ttlSeconds);
    } catch (error) {
      this.options.logger.warn(
        { reason: errorMessage(error) },
        'search: ошибка записи в кэш, результат все равно возвращен'
      );
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
