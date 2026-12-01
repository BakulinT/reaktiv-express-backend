import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';

/**
 * Присваивает запросу уникальный requestId, возвращает его в заголовке
 * X-Request-Id и сохраняет время старта для расчета длительности.
 */
export const requestContext: RequestHandler = (_req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.locals.startTime = Date.now();
  res.setHeader('X-Request-Id', requestId);
  next();
};

export function getRequestId(res: Response): string {
  const value = res.locals.requestId;
  return typeof value === 'string' ? value : 'unknown';
}

export function getDurationMs(res: Response): number {
  const start = res.locals.startTime;
  return typeof start === 'number' ? Date.now() - start : 0;
}
