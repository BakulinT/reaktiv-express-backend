import { z } from 'zod';
import { upstreamError } from '../lib/errors.js';
import { collapseWhitespace, normalizeSearchText } from '../lib/text.js';

/** Допустимые значения класса упаковки. */
export const PACKAGING_CLASSES = ['1', '2', '3', 'Нет упаковки'] as const;
export type PackagingClass = (typeof PACKAGING_CLASSES)[number];

/**
 * Fallback-значение класса упаковки, когда Kimi не указала класс
 * или он не входит в разрешенный список.
 */
export const NO_PACKAGING: PackagingClass = 'Нет упаковки';

export interface Reagent {
  name: string;
  packagingClass: PackagingClass;
}

const PACKAGING_SET = new Set<string>(PACKAGING_CLASSES);

/** JSON Schema для Structured Output Kimi (response_format = json_schema). */
export const REAGENTS_JSON_SCHEMA = {
  name: 'reagents_search_result',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['reagents'],
    properties: {
      reagents: {
        type: 'array',
        description: 'Список найденных реактивов. Пустой массив, если совпадений нет.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'packagingClass'],
          properties: {
            name: {
              type: 'string',
              description: 'Название реактива, как оно указано в источнике данных.'
            },
            packagingClass: {
              type: 'string',
              enum: [...PACKAGING_CLASSES],
              description:
                'Класс упаковки: "1", "2", "3" или "Нет упаковки", если класс не определен.'
            }
          }
        }
      }
    }
  }
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Схема «сырого» ответа Kimi. Используется для проверки недоверенных данных. */
const rawItemSchema = z.object({
  name: z.string(),
  packagingClass: z.unknown().optional()
});

const rawResponseSchema = z.object({
  reagents: z.array(rawItemSchema)
});

/**
 * Разбирает текстовый ответ Kimi (строка с JSON) в нормализованный список реактивов.
 *
 * Бросает 502, если ответ не является валидным JSON или структура не соответствует схеме.
 * Пустой массив `reagents` — это корректный результат «совпадений нет».
 */
export function parseReagentsResponse(content: string): Reagent[] {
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

  const reagents: Reagent[] = [];
  const seen = new Set<string>();

  for (const item of result.data.reagents) {
    const name = collapseWhitespace(item.name);
    if (name.length === 0) {
      continue;
    }

    const dedupeKey = normalizeSearchText(name);
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    reagents.push({ name, packagingClass: resolvePackagingClass(item.packagingClass) });
  }

  return reagents;
}

function resolvePackagingClass(raw: unknown): PackagingClass {
  if (typeof raw === 'string' && PACKAGING_SET.has(raw)) {
    return raw as PackagingClass;
  }
  return NO_PACKAGING;
}
