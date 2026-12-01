import { Router } from 'express';
import type { CacheStore } from '../../cache/types.js';

/**
 * Мониторинговые endpoints.
 * `/health/live` — процесс жив;
 * `/health/ready` — приложение готово принимать запросы (проверяет хранилище кэша/лимитов).
 * Kimi здесь намеренно не опрашивается.
 */
export function createHealthRouter(options: { cache: CacheStore }): Router {
  const router = Router();

  router.get('/live', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  router.get('/ready', async (_req, res) => {
    const cacheReady = await options.cache.isReady();
    if (cacheReady) {
      res.status(200).json({ status: 'ok', checks: { cache: options.cache.kind } });
      return;
    }
    res.status(503).json({ status: 'error', checks: { cache: 'unavailable' } });
  });

  return router;
}
