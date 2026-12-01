/** Схлопывает повторные пробельные символы и убирает пробелы по краям. */
export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Нормализация поисковой строки для валидации и построения ключа кэша:
 * trim + схлопывание пробелов + регистронезависимость.
 * Значимые символы (формулы, дефисы, точки, скобки) сохраняются.
 */
export function normalizeSearchText(value: string): string {
  return collapseWhitespace(value).toLowerCase();
}
