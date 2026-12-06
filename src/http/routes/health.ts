import { Router } from 'express';

/**
 * Мониторинговые endpoints.
 * `/health/live` — процесс жив;
 * `/health/ready` — приложение готово принимать запросы.
 * Kimi здесь намеренно не опрашивается.
 */
export function createHealthRouter(): Router {
  const router = Router();

  router.get('/live', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  router.get('/ready', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  return router;
}
