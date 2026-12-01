import type { ErrorRequestHandler, RequestHandler } from 'express';
import {
  AppError,
  internalError,
  payloadTooLargeError,
  validationError
} from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { getDurationMs, getRequestId } from './requestContext.js';
import { errorResponse } from './responses.js';

interface BodyParserError extends Error {
  type?: string;
}

/** Преобразует любое исключение во внутреннюю AppError с корректным статусом/кодом. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (typeof error === 'object' && error !== null) {
    const candidate = error as BodyParserError;
    if (candidate.type === 'entity.too.large') {
      return payloadTooLargeError();
    }
    if (candidate.type === 'entity.parse.failed') {
      return validationError('Некорректный JSON в теле запроса.');
    }
  }
  return internalError(error);
}

/** Обработчик несуществующих маршрутов. */
export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(errorResponse('NOT_FOUND', 'Маршрут не найден.'));
};

/**
 * Централизованный обработчик ошибок: логирует проблемную операцию
 * и возвращает публичный формат ответа без внутренних деталей.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    const appError = toAppError(error);
    const requestId = getRequestId(res);
    const durationMs = getDurationMs(res);
    const context = {
      requestId,
      method: req.method,
      path: req.path,
      status: appError.status,
      code: appError.code,
      durationMs
    };

    if (appError.status >= 500) {
      logger.error(
        { ...context, reason: error instanceof Error ? error.message : String(error) },
        'request: ошибка обработки запроса'
      );
    } else {
      logger.warn(context, 'request: запрос отклонен');
    }

    res.status(appError.status).json(errorResponse(appError.code, appError.message));
  };
}
