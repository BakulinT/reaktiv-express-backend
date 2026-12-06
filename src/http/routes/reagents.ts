import { Router, type RequestHandler } from 'express';
import type { AppConfig } from '../../config/env.js';
import type { ReagentSearchService } from '../../search/service.js';
import { validationError } from '../../lib/errors.js';
import { successResponse } from '../responses.js';
import { validateSearchBody } from '../validation.js';

export interface ReagentsRouterOptions {
  searchService: ReagentSearchService;
  config: AppConfig;
  rateLimiter: RequestHandler;
}

/** POST /search — определение единой рекомендуемой группы упаковки для списка реактивов через Kimi. */
export function createReagentsRouter(options: ReagentsRouterOptions): Router {
  const router = Router();

  router.post('/search', options.rateLimiter, async (req, res) => {
    if (!req.is('application/json')) {
      throw validationError('Заголовок Content-Type должен быть application/json.');
    }

    const name = validateSearchBody(req.body, options.config.maxNameLength);
    const packagingClass = await options.searchService.search(name);

    res.status(200).json(successResponse({ packagingClass }));
  });

  return router;
}
