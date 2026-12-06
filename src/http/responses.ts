import type { PackagingClass } from '../kimi/response.js';
import type { ErrorCode } from '../lib/errors.js';

export interface ApiErrorItem {
  code: ErrorCode | 'NOT_FOUND';
  message: string;
}

export interface ApiErrorResponse {
  status: 'error';
  data: [];
  errors: ApiErrorItem[];
}

/** Единая рекомендуемая группа упаковки для всего списка реактивов. */
export interface PackagingResult {
  packagingClass: PackagingClass;
}

export interface ApiSuccessResponse {
  status: 'success';
  data: PackagingResult;
  errors: [];
}

/** Успешный ответ единого формата. */
export function successResponse(data: PackagingResult): ApiSuccessResponse {
  return { status: 'success', data, errors: [] };
}

/** Ответ с ошибкой единого формата. */
export function errorResponse(code: ApiErrorItem['code'], message: string): ApiErrorResponse {
  return { status: 'error', data: [], errors: [{ code, message }] };
}
