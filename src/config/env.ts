import { z } from 'zod';

/** Значение настройки express `trust proxy`. */
export type TrustProxyValue = boolean | number | string | string[];

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  logLevel: string;
  kimi: {
    apiKey: string;
    baseUrl: string;
    model: string;
    temperature: number;
    timeoutMs: number;
    maxRetries: number;
    maxConcurrency: number;
    responseFormat: 'json_schema' | 'json_object';
    maxCompletionTokens: number;
  };
  cache: {
    enabled: boolean;
    redisUrl: string | undefined;
    ttlSeconds: number;
    negativeTtlSeconds: number;
  };
  rateLimit: {
    windowMs: number;
    max: number;
  };
  corsOrigins: string[];
  trustProxy: TrustProxyValue;
  maxNameLength: number;
  bodyLimit: string;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const boolEnv = (defaultValue: 'true' | 'false') =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(defaultValue)
    .transform((value) => value === 'true' || value === '1');

const intEnv = (defaultValue: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(defaultValue);

const numEnv = (defaultValue: number, min: number, max: number) =>
  z.coerce.number().min(min).max(max).default(defaultValue);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: intEnv(3000, 1, 65535),
  LOG_LEVEL: z.string().min(1).default('info'),

  KIMI_API_KEY: z.string().min(1),
  KIMI_BASE_URL: z
    .string()
    .min(1)
    .default('https://api.moonshot.ai/v1')
    .transform((value) => value.replace(/\/+$/, ''))
    .refine((value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    }, 'KIMI_BASE_URL должен быть корректным URL'),
  KIMI_MODEL: z.string().min(1).default('kimi-k2.6'),
  KIMI_TEMPERATURE: numEnv(0.2, 0, 2),
  KIMI_TIMEOUT_MS: intEnv(30000, 1000, 600000),
  KIMI_MAX_RETRIES: intEnv(2, 0, 5),
  KIMI_MAX_CONCURRENCY: intEnv(5, 1, 100),
  KIMI_RESPONSE_FORMAT: z.enum(['json_schema', 'json_object']).default('json_schema'),
  KIMI_MAX_COMPLETION_TOKENS: intEnv(2048, 64, 131072),

  CACHE_ENABLED: boolEnv('true'),
  REDIS_URL: z.string().optional(),
  CACHE_TTL_SECONDS: intEnv(86400, 1, 2592000),
  CACHE_NEGATIVE_TTL_SECONDS: intEnv(60, 1, 3600),

  RATE_LIMIT_WINDOW_MS: intEnv(60000, 1000, 3600000),
  RATE_LIMIT_MAX: intEnv(30, 1, 100000),

  CORS_ORIGINS: z.string().default(''),
  TRUST_PROXY: z.string().default('false'),

  MAX_NAME_LENGTH: intEnv(200, 1, 1000),
  BODY_LIMIT: z.string().min(1).default('8kb')
});

/** Разбирает строку TRUST_PROXY в значение, понятное Express. */
export function parseTrustProxy(raw: string): TrustProxyValue {
  const value = raw.trim();
  if (value === '' || value.toLowerCase() === 'false') {
    return false;
  }
  if (value.toLowerCase() === 'true') {
    return true;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  if (value.includes(',')) {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  return value;
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `  - ${path}: ${issue.message}`;
    })
    .join('\n');
}

/**
 * Загружает и валидирует конфигурацию. Бросает {@link ConfigError} без раскрытия секретов.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(`Некорректная конфигурация окружения:\n${formatIssues(parsed.error)}`);
  }
  const value = parsed.data;

  const corsOrigins = value.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  const redisUrl = value.REDIS_URL?.trim();

  return {
    nodeEnv: value.NODE_ENV,
    port: value.PORT,
    logLevel: value.LOG_LEVEL,
    kimi: {
      apiKey: value.KIMI_API_KEY,
      baseUrl: value.KIMI_BASE_URL,
      model: value.KIMI_MODEL,
      temperature: value.KIMI_TEMPERATURE,
      timeoutMs: value.KIMI_TIMEOUT_MS,
      maxRetries: value.KIMI_MAX_RETRIES,
      maxConcurrency: value.KIMI_MAX_CONCURRENCY,
      responseFormat: value.KIMI_RESPONSE_FORMAT,
      maxCompletionTokens: value.KIMI_MAX_COMPLETION_TOKENS
    },
    cache: {
      enabled: value.CACHE_ENABLED,
      redisUrl: redisUrl && redisUrl.length > 0 ? redisUrl : undefined,
      ttlSeconds: value.CACHE_TTL_SECONDS,
      negativeTtlSeconds: value.CACHE_NEGATIVE_TTL_SECONDS
    },
    rateLimit: {
      windowMs: value.RATE_LIMIT_WINDOW_MS,
      max: value.RATE_LIMIT_MAX
    },
    corsOrigins,
    trustProxy: parseTrustProxy(value.TRUST_PROXY),
    maxNameLength: value.MAX_NAME_LENGTH,
    bodyLimit: value.BODY_LIMIT
  };
}
