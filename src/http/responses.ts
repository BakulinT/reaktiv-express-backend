import type { Reagent } from '../kimi/response.js';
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

export interface ApiSuccessResponse {
  status: 'success';
  data: Reagent[];
  errors: [];
}

/** Успешный ответ единого формата. */
export function successResponse(data: Reagent[]): ApiSuccessResponse {
  return { status: 'success', data, errors: [] };
}

/** Ответ с ошибкой единого формата. */
export function errorResponse(code: ApiErrorItem['code'], message: string): ApiErrorResponse {
  return { status: 'error', data: [], errors: [{ code, message }] };
}
