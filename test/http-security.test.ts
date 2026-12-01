import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ReagentSearchService } from '../src/search/service.js';
import { createTestApp, kimiErrorResponse, kimiResponse, sequenceFetch } from './helpers.js';

const SEARCH_PATH = '/api/v1/reagents/search';

describe('Ограничение частоты запросов', () => {
  it('12. возвращает 429 при превышении лимита', async () => {
    const fetch = sequenceFetch(kimiResponse([{ name: 'Ацетон', packagingClass: '2' }]));
    const { app } = createTestApp({
      env: { RATE_LIMIT_MAX: '1', RATE_LIMIT_WINDOW_MS: '60000' },
      fetchImpl: fetch.fetchImpl
    });

    const first = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон' });
    const second = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.body).toMatchObject({
      status: 'error',
      data: [],
      errors: [{ code: 'RATE_LIMITED' }]
    });
  });
});

describe('CORS', () => {
  it('13. разрешает настроенный origin и отклоняет неразрешенный', async () => {
    const fetch = sequenceFetch(kimiResponse([]));
    const { app } = createTestApp({
      env: { CORS_ORIGINS: 'https://allowed.example' },
      fetchImpl: fetch.fetchImpl
    });

    const allowed = await request(app)
      .post(SEARCH_PATH)
      .set('Origin', 'https://allowed.example')
      .send({ name: 'Ацетон' });

    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://allowed.example');

    const forbidden = await request(app)
      .post(SEARCH_PATH)
      .set('Origin', 'https://evil.example')
      .send({ name: 'Ацетон' });

    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toMatchObject({
      status: 'error',
      data: [],
      errors: [{ code: 'FORBIDDEN' }]
    });
  });

  it('13. корректно обрабатывает preflight OPTIONS', async () => {
    const { app } = createTestApp({
      env: { CORS_ORIGINS: 'https://allowed.example' },
      fetchImpl: sequenceFetch(kimiResponse([])).fetchImpl
    });

    const res = await request(app)
      .options(SEARCH_PATH)
      .set('Origin', 'https://allowed.example')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });

  it('разрешает запросы без заголовка Origin (server-to-server)', async () => {
    const { app } = createTestApp({
      env: { CORS_ORIGINS: 'https://allowed.example' },
      fetchImpl: sequenceFetch(kimiResponse([])).fetchImpl
    });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон' });
    expect(res.status).toBe(200);
  });
});

describe('Обработка ошибок', () => {
  it('14. не раскрывает внутренние детали исключения в публичном ответе', async () => {
    const failingService = {
      search: async () => {
        throw new Error('SECRET-DB-CONNECTION-STRING');
      }
    } as unknown as ReagentSearchService;

    const { app } = createTestApp({ searchService: failingService });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон' });

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({
      status: 'error',
      data: [],
      errors: [{ code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' }]
    });
    expect(res.text).not.toContain('SECRET');
  });

  it('14. не передает клиенту тело ошибки провайдера', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(401));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон' });

    expect(res.status).toBe(502);
    expect(res.text).not.toContain('upstream failure');
  });

  it('возвращает 404 для неизвестного маршрута', async () => {
    const { app } = createTestApp({ fetchImpl: sequenceFetch(kimiResponse([])).fetchImpl });

    const res = await request(app).get('/api/v1/unknown');

    expect(res.status).toBe(404);
    expect(res.body.errors[0].code).toBe('NOT_FOUND');
  });
});

describe('Health-эндпоинты', () => {
  it('GET /health/live возвращает 200', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /health/ready возвращает 200 при доступном хранилище', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok' });
  });
});
