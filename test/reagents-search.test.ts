import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  createTestApp,
  hangingFetch,
  kimiContentResponse,
  kimiErrorResponse,
  kimiResponse,
  networkErrorFetch,
  sequenceFetch
} from './helpers.js';

const SEARCH_PATH = '/api/v1/reagents/search';

describe('POST /api/v1/reagents/search', () => {
  it('1. возвращает ожидаемый список реактивов', async () => {
    const fetch = sequenceFetch(
      kimiResponse([
        { name: 'Ацетон', packagingClass: '2' },
        { name: 'Серная кислота', packagingClass: '1' }
      ])
    );
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'success',
      data: [
        { name: 'Ацетон', packagingClass: '2' },
        { name: 'Серная кислота', packagingClass: '1' }
      ],
      errors: []
    });
    expect(fetch.calls()).toBe(1);
  });

  it('2. нормализует пробелы по краям и использует кэш для эквивалентных запросов', async () => {
    const fetch = sequenceFetch(kimiResponse([{ name: 'Натрий', packagingClass: '3' }]));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const first = await request(app).post(SEARCH_PATH).send({ name: 'Натрий' });
    const second = await request(app).post(SEARCH_PATH).send({ name: '  натрий  ' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(fetch.calls()).toBe(1);
  });

  it('3. отклоняет пустую строку и строку из пробелов', async () => {
    const { app } = createTestApp({ fetchImpl: sequenceFetch(kimiResponse([])).fetchImpl });

    for (const name of ['', '   ', '\t\n']) {
      const res = await request(app).post(SEARCH_PATH).send({ name });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        status: 'error',
        data: [],
        errors: [{ code: 'VALIDATION_ERROR' }]
      });
    }
  });

  it('4. отклоняет отсутствующее поле, неверный тип и слишком длинное название', async () => {
    const { app, config } = createTestApp({ fetchImpl: sequenceFetch(kimiResponse([])).fetchImpl });

    const missing = await request(app).post(SEARCH_PATH).send({});
    expect(missing.status).toBe(400);
    expect(missing.body.errors[0].code).toBe('VALIDATION_ERROR');

    const wrongType = await request(app).post(SEARCH_PATH).send({ name: 123 });
    expect(wrongType.status).toBe(400);

    const tooLong = await request(app)
      .post(SEARCH_PATH)
      .send({ name: 'а'.repeat(config.maxNameLength + 1) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.errors[0].code).toBe('VALIDATION_ERROR');
  });

  it('5. возвращает контролируемую ошибку при некорректном JSON', async () => {
    const { app } = createTestApp({ fetchImpl: sequenceFetch(kimiResponse([])).fetchImpl });

    const res = await request(app)
      .post(SEARCH_PATH)
      .set('Content-Type', 'application/json')
      .send('{"name": ');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      status: 'error',
      data: [],
      errors: [{ code: 'VALIDATION_ERROR' }]
    });
  });

  it('6. корректный ответ Kimi без совпадений возвращает 200 и пустой список', async () => {
    const fetch = sequenceFetch(kimiResponse([]));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'Несуществующий реактив' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'success', data: [], errors: [] });
    expect(fetch.calls()).toBe(1);
  });

  it('7. заменяет отсутствующий или некорректный класс упаковки на "Нет упаковки"', async () => {
    const fetch = sequenceFetch(
      kimiResponse([
        { name: 'Без класса' },
        { name: 'Неверный класс', packagingClass: '9' },
        { name: 'Числовой класс', packagingClass: 2 },
        { name: 'Дубликат', packagingClass: '1' },
        { name: 'дубликат', packagingClass: '1' },
        { name: '   ', packagingClass: '1' }
      ])
    );
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { name: 'Без класса', packagingClass: 'Нет упаковки' },
      { name: 'Неверный класс', packagingClass: 'Нет упаковки' },
      { name: 'Числовой класс', packagingClass: 'Нет упаковки' },
      { name: 'Дубликат', packagingClass: '1' }
    ]);
  });

  it('8. не отдает невалидную структуру ответа Kimi как успешный результат', async () => {
    const invalidStructures = ['not json at all', '{"reagents":"no"}', '{"items":[]}', '{}'];

    for (const content of invalidStructures) {
      const fetch = sequenceFetch(kimiContentResponse(content));
      const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

      const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

      expect(res.status).toBe(502);
      expect(res.body).toMatchObject({
        status: 'error',
        data: [],
        errors: [{ code: 'UPSTREAM_ERROR' }]
      });
    }
  });

  it('9a. ошибка авторизации Kimi возвращает 502 без повторов', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(401));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
    expect(fetch.calls()).toBe(1);
  });

  it('9b. ответ 429 возвращает 502 после исчерпания повторов', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(429, { 'retry-after': '0' }));
    const { app } = createTestApp({ env: { KIMI_MAX_RETRIES: '0' }, fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
  });

  it('9c. ответ 5xx возвращает 502', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(503));
    const { app } = createTestApp({ env: { KIMI_MAX_RETRIES: '0' }, fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
  });

  it('9d. сетевой сбой возвращает 502', async () => {
    const { app } = createTestApp({
      env: { KIMI_MAX_RETRIES: '0' },
      fetchImpl: networkErrorFetch()
    });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
  });

  it('9e. таймаут запроса возвращает 504', async () => {
    const { app } = createTestApp({
      env: { KIMI_TIMEOUT_MS: '1000' },
      fetchImpl: hangingFetch()
    });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(504);
    expect(res.body.errors[0].code).toBe('UPSTREAM_TIMEOUT');
  });

  it('10. повторный идентичный запрос использует кэш и не вызывает Kimi повторно', async () => {
    const fetch = sequenceFetch(kimiResponse([{ name: 'Этанол', packagingClass: '1' }]));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const first = await request(app).post(SEARCH_PATH).send({ name: 'Этанол' });
    const second = await request(app).post(SEARCH_PATH).send({ name: 'Этанол' });

    expect(first.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(fetch.calls()).toBe(1);
  });

  it('11. не кэширует ошибки Kimi', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(401));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const first = await request(app).post(SEARCH_PATH).send({ name: 'тест' });
    const second = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(first.status).toBe(502);
    expect(second.status).toBe(502);
    expect(fetch.calls()).toBe(2);
  });
});
