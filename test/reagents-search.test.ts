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

/** Достает системную инструкцию из тела запроса к Kimi для проверки промта. */
function systemPromptFromBody(body: string): string {
  const payload = JSON.parse(body) as { messages?: { role: string; content: string }[] };
  return payload.messages?.find((message) => message.role === 'system')?.content ?? '';
}

describe('POST /api/v1/reagents/search', () => {
  it('1. возвращает единую рекомендуемую группу упаковки для всего списка', async () => {
    const fetch = sequenceFetch(kimiResponse('1'));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app)
      .post(SEARCH_PATH)
      .send({ name: 'Ацетон, Серная кислота, Натрий' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'success',
      data: { packagingClass: '1' },
      errors: []
    });
    expect(fetch.calls()).toBe(1);
  });

  it('2. отклоняет пустую строку и строку из пробелов', async () => {
    const { app } = createTestApp({ fetchImpl: sequenceFetch(kimiResponse('Нет упаковки')).fetchImpl });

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

  it('3. отклоняет отсутствующее поле, неверный тип и слишком длинный список', async () => {
    const { app, config } = createTestApp({
      fetchImpl: sequenceFetch(kimiResponse('Нет упаковки')).fetchImpl
    });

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

  it('4. возвращает контролируемую ошибку при некорректном JSON', async () => {
    const { app } = createTestApp({
      fetchImpl: sequenceFetch(kimiResponse('Нет упаковки')).fetchImpl
    });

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

  it('5. возвращает "Нет упаковки", если группа не определена ни для одного реактива', async () => {
    const fetch = sequenceFetch(kimiResponse('Нет упаковки'));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'Некие вещества' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'success',
      data: { packagingClass: 'Нет упаковки' },
      errors: []
    });
  });

  it('6. выбирает наиболее приоритетную группу и инструктирует Kimi о приоритете', async () => {
    const fetch = sequenceFetch(kimiResponse('1'));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app)
      .post(SEARCH_PATH)
      .send({ name: 'Вещество группы II, Вещество группы I' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ packagingClass: '1' });

    const prompt = systemPromptFromBody(fetch.bodies[0] ?? '');
    expect(prompt).toContain('наиболее приоритетная');
    expect(prompt).toContain('"1" старше "2"');
    expect(prompt).toContain('"2" старше "3"');
  });

  it('7. неопределённые реактивы не влияют на итоговый выбор группы', async () => {
    const fetch = sequenceFetch(kimiResponse('2'));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app)
      .post(SEARCH_PATH)
      .send({ name: 'Известный реактив, Неизвестный реактив' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ packagingClass: '2' });

    const prompt = systemPromptFromBody(fetch.bodies[0] ?? '');
    expect(prompt).toContain('группа не определена');
    expect(prompt).toContain('не влияют на итоговый выбор');
  });

  it('8. заменяет некорректное или отсутствующее значение группы на "Нет упаковки"', async () => {
    for (const content of ['{"packagingClass":"9"}', '{"packagingClass":null}']) {
      const fetch = sequenceFetch(kimiContentResponse(content));
      const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

      const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ packagingClass: 'Нет упаковки' });
    }
  });

  it('9. не отдает невалидную структуру ответа Kimi как успешный результат', async () => {
    const invalidStructures = ['not json at all', '{"items":[]}', '{}'];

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

  it('10. ошибка авторизации Kimi возвращает 502 без повторов', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(401));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
    expect(fetch.calls()).toBe(1);
  });

  it('11. ответ 429 возвращает 502 после исчерпания повторов', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(429, { 'retry-after': '0' }));
    const { app } = createTestApp({ env: { KIMI_MAX_RETRIES: '0' }, fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
  });

  it('12. ответ 5xx возвращает 502', async () => {
    const fetch = sequenceFetch(kimiErrorResponse(503));
    const { app } = createTestApp({ env: { KIMI_MAX_RETRIES: '0' }, fetchImpl: fetch.fetchImpl });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
  });

  it('13. сетевой сбой возвращает 502', async () => {
    const { app } = createTestApp({
      env: { KIMI_MAX_RETRIES: '0' },
      fetchImpl: networkErrorFetch()
    });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(502);
    expect(res.body.errors[0].code).toBe('UPSTREAM_ERROR');
  });

  it('14. таймаут запроса возвращает 504', async () => {
    const { app } = createTestApp({
      env: { KIMI_TIMEOUT_MS: '1000' },
      fetchImpl: hangingFetch()
    });

    const res = await request(app).post(SEARCH_PATH).send({ name: 'тест' });

    expect(res.status).toBe(504);
    expect(res.body.errors[0].code).toBe('UPSTREAM_TIMEOUT');
  });

  it('15. не кэширует ответы: повторный идентичный список снова обращается к Kimi', async () => {
    const fetch = sequenceFetch(kimiResponse('1'));
    const { app } = createTestApp({ fetchImpl: fetch.fetchImpl });

    const first = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон, Натрий' });
    const second = await request(app).post(SEARCH_PATH).send({ name: 'Ацетон, Натрий' });

    expect(first.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(fetch.calls()).toBe(2);
  });
});
