import { z } from 'zod';
import { upstreamError } from '../lib/errors.js';

/** Допустимые значения рекомендуемой группы упаковки. */
export const PACKAGING_CLASSES = ['1', '2', '3', 'Нет упаковки'] as const;
export type PackagingClass = (typeof PACKAGING_CLASSES)[number];

/**
 * Значение, обозначающее отсутствие рекомендуемой группы упаковки
 * (когда ни для одного реактива группу определить не удалось).
 */
export const NO_PACKAGING: PackagingClass = 'Нет упаковки';

const PACKAGING_SET = new Set<string>(PACKAGING_CLASSES);

/** Проверяет, что значение является допустимой группой упаковки. */
export function isPackagingClass(value: unknown): value is PackagingClass {
  return typeof value === 'string' && PACKAGING_SET.has(value);
}

/** JSON Schema для Structured Output Kimi (response_format = json_schema). */
export const PACKAGING_JSON_SCHEMA = {
  name: 'reagents_packaging_result',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['packagingClass'],
    properties: {
      packagingClass: {
        type: 'string',
        enum: [...PACKAGING_CLASSES],
        description:
          'Единая рекомендуемая группа упаковки для всего списка реактивов: "1", "2", "3" ' +
          'или "Нет упаковки", если группу определить не удалось.'
      }
    }
  }
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Схема «сырого» ответа Kimi. Используется для проверки недоверенных данных. */
const rawResponseSchema = z.object({
  packagingClass: z.unknown()
});

/**
 * Разбирает текстовый ответ Kimi (строка с JSON) в единую рекомендуемую группу упаковки.
 *
 * Бросает 502, если ответ не является валидным JSON или структура не соответствует схеме.
 * Значение "Нет упаковки" — корректный результат «группа не определена», а не ошибка.
 */
export function parsePackagingClassResponse(content: string): PackagingClass {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.trim());
  } catch (error) {
    throw upstreamError(error);
  }

  const result = rawResponseSchema.safeParse(parsed);
  if (!result.success || !isRecord(parsed)) {
    throw upstreamError();
  }

  return resolvePackagingClass(result.data.packagingClass);
}

function resolvePackagingClass(raw: unknown): PackagingClass {
  return isPackagingClass(raw) ? raw : NO_PACKAGING;
}
