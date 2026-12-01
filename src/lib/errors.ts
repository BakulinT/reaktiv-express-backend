/** Стабильные коды ошибок, пригодные для обработки фронтендом. */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface AppErrorOptions {
  status: number;
  code: ErrorCode;
  /** Публичное сообщение (на русском). Отдается клиенту при `expose: true`. */
  message: string;
  /** Если false — клиенту вернется обобщенное сообщение, детали останутся только в логе. */
  expose?: boolean;
  cause?: unknown;
}

/**
 * Внутренняя ошибка приложения. Централизованно преобразуется middleware
 * в публичный формат ответа.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly status: number;
  readonly code: ErrorCode;
  readonly expose: boolean;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.status = options.status;
    this.code = options.code;
    this.expose = options.expose ?? true;
  }
}

/** Ошибка 400: некорректный ввод. */
export function validationError(message: string): AppError {
  return new AppError({ status: 400, code: 'VALIDATION_ERROR', message });
}

/** Ошибка 413: превышен размер тела запроса. */
export function payloadTooLargeError(): AppError {
  return new AppError({
    status: 413,
    code: 'PAYLOAD_TOO_LARGE',
    message: 'Размер запроса превышает допустимый.'
  });
}

/** Ошибка 403: origin не разрешен. */
export function forbiddenError(message = 'Источник запроса не разрешен.'): AppError {
  return new AppError({ status: 403, code: 'FORBIDDEN', message });
}

/** Ошибка 429: превышен лимит запросов. */
export function rateLimitedError(message = 'Слишком много запросов. Попробуйте позже.'): AppError {
  return new AppError({ status: 429, code: 'RATE_LIMITED', message });
}

/** Ошибка 502: Kimi вернула ошибку или ответ невозможно корректно разобрать. */
export function upstreamError(cause?: unknown): AppError {
  return new AppError({
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: 'Сервис поиска временно вернул некорректный ответ. Попробуйте позже.',
    expose: true,
    cause
  });
}

/** Ошибка 504: истек таймаут ожидания ответа Kimi. */
export function upstreamTimeoutError(cause?: unknown): AppError {
  return new AppError({
    status: 504,
    code: 'UPSTREAM_TIMEOUT',
    message: 'Превышено время ожидания ответа сервиса поиска. Попробуйте позже.',
    expose: true,
    cause
  });
}

/** Ошибка 503: недоступна критическая инфраструктура. */
export function serviceUnavailableError(message: string, cause?: unknown): AppError {
  return new AppError({
    status: 503,
    code: 'SERVICE_UNAVAILABLE',
    message,
    expose: true,
    cause
  });
}

/** Ошибка 500: непредвиденная внутренняя ошибка. */
export function internalError(cause?: unknown): AppError {
  return new AppError({
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'Внутренняя ошибка сервера.',
    expose: false,
    cause
  });
}
