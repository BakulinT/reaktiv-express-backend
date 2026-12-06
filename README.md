# Reaktiv Express — backend-прокси к Kimi API

Backend-приложение (прокси) между фронтендом и Kimi API. Принимает список названий
реактивов одной строкой, через LLM (Kimi) определяет единую рекомендуемую группу
упаковки для всего списка, нормализует ответ и отдает фронтенду в едином контракте.

## 1. Назначение и поток данных

```
Frontend ──▶ POST /api/v1/reagents/search ──▶ Backend ──▶ Kimi API (chat/completions,
                                                       Structured Output / JSON)
                                             │             │
                                             ◀── нормализация + валидация ────────┘
```

1. Фронтенд отправляет `{"name": "<список реактивов одной строкой>"}`.
2. Backend валидирует вход.
3. Весь список уходит в Kimi **одним** запросом для совместного анализа;
   ответ строго валидируется и нормализуется (`packagingClass` приводится к допустимым значениям).
4. Результат возвращается в едином формате.

## 2. Технологии

- Node.js 26 (LTS), TypeScript (strict, ESM, NodeNext).
- Express 5 — HTTP-слой.
- Zod — валидация конфигурации, входного тела и ответа Kimi.
- pino — структурированные логи (секреты скрыты через `redact`).
- ioredis + rate-limit-redis + express-rate-limit — rate limiting в Redis.
- helmet, cors — HTTP-безопасность и CORS-allowlist.
- Vitest + Supertest — автотесты.
- Docker / Docker Compose + Nginx — запуск и reverse proxy.

## 3. Требования к окружению

- Node.js **26+** (проверено на v26.3.0), npm 11+.
- Docker и Docker Compose — для контейнерного запуска.
- Redis — общее хранилище лимитов в production (для локальной разработки не обязателен).
- Ключ Kimi API.

## 4. Установка и локальный запуск

```bash
npm install
cp .env.example .env
cp nginx/nginx.conf.example nginx/nginx.conf

# заполните KIMI_API_KEY (и при необходимости CORS_ORIGINS, REDIS_URL)
# запуск с --watch и автоперезагрузкой
npm run dev
```

`npm run dev` использует `--env-file-if-exists=.env` (встроено в Node, без dotenv).

Проверка:

```bash
curl http://localhost:3000/health/live
curl http://localhost:3000/health/ready
```

## 5. Переменные окружения

Полный список с безопасными значениями — в `.env.example`. Кратко:

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `PORT` | `3000` | Порт HTTP-сервера |
| `LOG_LEVEL` | `info` | Уровень логов pino (`silent` — выключить) |
| `KIMI_API_KEY` | — (**обязательно**) | Секретный ключ Kimi |
| `KIMI_BASE_URL` | `https://api.moonshot.ai/v1` | Базовый URL Kimi API |
| `KIMI_MODEL` | `kimi-k3` | Модель |
| `KIMI_TIMEOUT_MS` | `60000` | Таймаут одного запроса к Kimi (мс) |
| `KIMI_MAX_RETRIES` | `2` | Повторы для временных ошибок (429/5xx/сеть) |
| `KIMI_MAX_CONCURRENCY` | `5` | Макс. одновременных запросов к Kimi |
| `KIMI_RESPONSE_FORMAT` | `json_schema` | `json_schema` (Structured Output) или `json_object` |
| `KIMI_MAX_COMPLETION_TOKENS` | `8192` | Лимит длины ответа модели |
| `REDIS_URL` | — | Redis для общих лимитов. Без него — in-memory |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Окно rate limit (мс) |
| `RATE_LIMIT_MAX` | `20` | Максимум запросов на IP за окно |
| `CORS_ORIGINS` | — (пусто) | Allowlist origin через запятую |
| `TRUST_PROXY` | `false` | Настройка `trust proxy` Express |
| `MAX_NAME_LENGTH` | `200` | Максимальная длина названия реактива |
| `BODY_LIMIT` | `8kb` | Лимит размера JSON-тела |

## 6. Запуск через Docker Compose

```bash
# заполните KIMI_API_KEY и CORS_ORIGINS
cp .env.example .env
# при необходимости измените конфигурацию 
cp nginx/nginx.conf.example nginx/nginx.conf 
docker compose up --build
```

Поднимаются три сервиса:

- `nginx` — reverse proxy, публикует порт `80`;
- `backend` — приложение (внутренний порт `3000`);
- `redis` — общее хранилище лимитов.

Проверка: `curl http://localhost/health/ready`.

## 7. Production-сборка

```bash
npm run build             # tsc -> dist/
npm start                 # node --env-file-if-exists=.env dist/index.js
```

Внутри Docker сборка выполняется в многоэтапном `Dockerfile` (builder → runtime),
итоговый образ запускается от непривилегированного пользователя `node`.

## 8. Домен, Nginx и HTTPS/TLS

В поставке Nginx работает как reverse proxy **только по HTTP** и слушает порт `80`.
HTTPS в контейнере **не настроен**.

Для production HTTPS выполните один из вариантов на уровне инфраструктуры:

- внешний балансировщик/ingress перед Nginx (наиболее предпочтительно);
- Certbot/Let's Encrypt: получите сертификаты и добавьте в Nginx `server { listen 443 ssl; ... }`
  с путями к `fullchain.pem`/`privkey.pem`, а также редирект с `80` на `443`;
- либо terminate TLS на отдельном reverse proxy/файрволе.

Дополнительно на сервере:
- направьте домен (A/AAAA) на сервер;
- откройте порты `80` (и `443` при HTTPS) в файрволе;
- задайте `TRUST_PROXY=1` (один доверенный прокси — Nginx), если TLS/проксирование
  добавляет еще один hop, значение увеличьте осознанно;
- укажите реальные домены фронтенда в `CORS_ORIGINS`.

## 9. Тесты и проверки качества

```bash
npm run typecheck         # tsc --noEmit
npm run lint              # eslint
npm test                  # vitest run (24 теста)
npm run build             # production-сборка
```

Тесты не обращаются к настоящему Kimi API и не расходуют токены: HTTP-клиент Kimi
подменяется. Покрыты сценарии контракта, валидации, выбора наиболее приоритетной
группы, обработки неопределённых реактивов, отсутствия группы, ошибок провайдера,
таймаута, rate limiting, CORS и отсутствия утечек деталей исключений.

## 10. API

### POST /api/v1/reagents/search

Определяет единую рекомендуемую группу упаковки для переданного списка реактивов.
Весь список анализируется Kimi совместно в одном запросе.

Заголовки запроса: `Content-Type: application/json`, `Accept: application/json`.

Тело: `{ "name": "Ацетон, Серная кислота, Натрий" }` — список названий всех выбранных
реактивов одной строкой, не пустой после `trim`, до `MAX_NAME_LENGTH` символов,
без управляющих символов.

Итоговая группа выбирается как наиболее приоритетная (старшая) среди определённых:
`"1"` старше `"2"`, `"2"` старше `"3"`. Реактивы, для которых группа не определена,
не влияют на итоговый выбор.

Допустимые значения `packagingClass`: `"1"`, `"2"`, `"3"`, `"Нет упаковки"`.

**Успех — 200:**

```json
{
  "status": "success",
  "data": { "packagingClass": "1" },
  "errors": []
}
```

Значение `"Нет упаковки"` (200) означает, что ни для одного реактива списка группу
определить не удалось. Это корректный результат («группа не определена»), а не техническая
ошибка обработки запроса.

**Ошибка — 4xx/5xx:** тот же каркас с `status: "error"` и `errors`:

```json
{
  "status": "error",
  "data": [],
  "errors": [{ "code": "VALIDATION_ERROR", "message": "Укажи название реактива." }]
}
```

| HTTP | `code` | Когда |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Некорректное тело/JSON/поле `name` |
| 403 | `FORBIDDEN` | `Origin` не входит в `CORS_ORIGINS` |
| 404 | `NOT_FOUND` | Неизвестный маршрут |
| 413 | `PAYLOAD_TOO_LARGE` | Тело больше `BODY_LIMIT` |
| 429 | `RATE_LIMITED` | Превышен лимит запросов |
| 502 | `UPSTREAM_ERROR` | Kimi вернула ошибку/некорректный ответ |
| 503 | `SERVICE_UNAVAILABLE` | Недоступно хранилище лимитов |
| 504 | `UPSTREAM_TIMEOUT` | Таймаут ожидания Kimi |

Служебные endpoints: `GET /health/live` (процесс жив), `GET /health/ready`
(готов принимать запросы).

### Пример curl

```bash
curl -X POST http://localhost:3000/api/v1/reagents/search \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{"name":"Ацетон, Серная кислота"}'
```

### Пример вызова с фронтенда

```javascript
// Замените reaktiv.example на реальный домен вашего сервера.
const response = await fetch("https://reaktiv.example/api/v1/reagents/search", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Accept": "application/json"
  },
  body: JSON.stringify({ name: "Ацетон, Серная кислота" })
});

const result = await response.json();

if (!response.ok || result.status !== "success") {
  const message = result.errors?.[0]?.message ?? "Не удалось выполнить поиск";
  throw new Error(message);
}

// Единая рекомендуемая группа упаковки для всего списка: "1" | "2" | "3" | "Нет упаковки".
console.log(result.data.packagingClass);
```

## 11. Rate limiting

**Rate limiting.** Ограничение по IP, настраивается `RATE_LIMIT_WINDOW_MS` и
`RATE_LIMIT_MAX`. В production используется общий Redis-store (worker-ы делят лимиты),
иначе — in-memory. Превышение — HTTP `429`. Если хранилище лимитов недоступно,
защита намеренно не отключается: запрос завершается `503` (безопасный режим).
Дополнительно ограничивается число одновременных обращений к Kimi
(`KIMI_MAX_CONCURRENCY`).

## 12. Структура проекта

```
src/
  index.ts                 bootstrap: конфигурация, зависимости, graceful shutdown
  config/env.ts            схема и загрузка переменных окружения (Zod)
  lib/                     errors, logger, semaphore
  kimi/                    client (таймаут/повторы), prompt, разбор и нормализация
  redis/client.ts          создание Redis-клиента
  search/service.ts        вызов Kimi для совместного анализа списка реактивов
  http/                    app, маршруты, CORS, rate limit, ошибки, requestId
test/                      helpers + тесты контракта и безопасности
nginx/nginx.conf.example
.env.example
Dockerfile
docker-compose.yml
```
