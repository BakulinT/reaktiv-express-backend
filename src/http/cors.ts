import cors from 'cors';
import type { RequestHandler } from 'express';
import { forbiddenError } from '../lib/errors.js';

/**
 * Пропускает только разрешенные CORS-origin. Запросы без заголовка Origin
 * (server-to-server, curl) не ограничиваются. Same-origin запросы (когда
 * фронтенд отдается тем же доменом через Nginx) тоже разрешены.
 */
export function createOriginGuard(allowedOrigins: string[]): RequestHandler {
  const allowAll = allowedOrigins.includes('*');
  const allowed = new Set(allowedOrigins);

  return (req, _res, next) => {
    const origin = req.headers.origin;
    if (!origin) {
      next();
      return;
    }
    if (allowAll || allowed.has(origin) || isSameOrigin(origin, req.headers.host)) {
      next();
      return;
    }
    next(forbiddenError());
  };
}

/** Раздает корректные CORS-заголовки для уже проверенного origin. */
export function createCorsMiddleware(): RequestHandler {
  return cors({
    origin: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
    credentials: false,
    maxAge: 600
  });
}

function isSameOrigin(origin: string, host: string | undefined): boolean {
  if (!host) {
    return false;
  }
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
