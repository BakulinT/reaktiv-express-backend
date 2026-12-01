import { validationError } from '../lib/errors.js';

/** Управляющие символы (кроме пробельных) недопустимы в названии реактива. */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function hasControlCharacters(value: string): boolean {
  return CONTROL_CHARS.test(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Валидирует тело запроса поиска и возвращает очищенное название.
 * Все ошибки — единый формат с понятным русским сообщением.
 */
export function validateSearchBody(body: unknown, maxNameLength: number): string {
  if (!isPlainObject(body)) {
    throw validationError('Тело запроса должно быть JSON-объектом.');
  }

  const rawName = body.name;
  if (rawName === undefined || rawName === null) {
    throw validationError('Укажи название реактива.');
  }
  if (typeof rawName !== 'string') {
    throw validationError('Поле "name" должно быть строкой.');
  }

  const name = rawName.trim();
  if (name.length === 0) {
    throw validationError('Укажи название реактива.');
  }
  if (name.length > maxNameLength) {
    throw validationError(`Длина названия не должна превышать ${maxNameLength} символов.`);
  }
  if (hasControlCharacters(name)) {
    throw validationError('Название содержит недопустимые управляющие символы.');
  }

  return name;
}
