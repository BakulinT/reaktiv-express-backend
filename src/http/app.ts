import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import type { CacheStore } from '../cache/types.js';
import type { AppConfig } from '../config/env.js';
import type { Logger } from '../lib/logger.js';
import type { ReagentSearchService } from '../search/service.js';
import { createCorsMiddleware, createOriginGuard } from './cors.js';
import { createErrorHandler, notFoundHandler } from './errorHandler.js';
import { requestContext } from './requestContext.js';
import { createHealthRouter } from './routes/health.js';
import { createReagentsRouter } from './routes/reagents.js';

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  searchService: ReagentSearchService;
  cache: CacheStore;
  rateLimiter: RequestHandler;
}

/**
 * Собирает Express-приложение из готовых зависимостей.
 * Порядок middleware: безопасность → контекст → CORS → парсинг тела → маршруты → 404 → обработчик ошибок.
 */
export function createApp(deps: AppDependencies): Express {
  const { config, logger, searchService, cache, rateLimiter } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(helmet());
  app.use(requestContext);
  app.use(createOriginGuard(config.corsOrigins));
  app.use(createCorsMiddleware());
  app.use(express.json({ limit: config.bodyLimit }));

  app.use('/health', createHealthRouter({ cache }));
  app.use(
    '/api/v1/reagents',
    createReagentsRouter({ searchService, config, rateLimiter })
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
