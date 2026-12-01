import { createRequire } from 'node:module';
import pino, {
  type DestinationStream,
  type Logger,
  type LoggerOptions as PinoLoggerOptions
} from 'pino';

export type { Logger };

export interface LoggerOptions {
  level: string;
  /** Человекочитаемый вывод (только для локальной разработки). */
  pretty?: boolean;
}

/** pino-pretty — devDependency, поэтому подгружаем его лениво, только в dev. */
const nodeRequire = createRequire(import.meta.url);

type PrettyStreamFactory = (options: {
  colorize: boolean;
  translateTime: string;
  ignore: string;
  destination: DestinationStream;
}) => DestinationStream;

/**
 * Создает структурный логгер. Секреты исключены через redact,
 * чтобы API key и заголовки авторизации не попадали в логи.
 */
export function createLogger({ level, pretty = false }: LoggerOptions): Logger {
  const options: PinoLoggerOptions = {
    level,
    base: { service: 'reaktiv-express-backend' },
    redact: {
      paths: [
        'req.headers.authorization',
        'headers.authorization',
        'authorization',
        'apiKey',
        '*.apiKey',
        'kimi.apiKey'
      ],
      remove: true
    }
  };

  if (!pretty) {
    return pino(options);
  }

  // Вывод направляем в process.stdout, а не в сырой fd 1 (как pino-pretty по
  // умолчанию). Только TTY-поток выполняет преобразование UTF-8 → UTF-16
  // (WriteConsoleW), поэтому кириллица не «ломается» при не-UTF-8 кодовой
  // странице консоли Windows (например CP866). Чтобы писать в поток главного
  // процесса, prettifier запускаем здесь, а не через worker-транспорт pino.
  const prettyStream = (nodeRequire('pino-pretty') as PrettyStreamFactory)({
    colorize: true,
    translateTime: 'SYS:standard',
    ignore: 'pid,hostname,service',
    destination: process.stdout
  });

  return pino(options, prettyStream);
}
