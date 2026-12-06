import request from 'supertest';

import { createApp } from '../src/app';

describe('GET /health', () => {
  const app = createApp();

  it('200 { status: "ok" } 를 반환한다', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('허용된 클라이언트 Origin 에 CORS 헤더를 붙인다', async () => {
    const res = await request(app).get('/health').set('Origin', 'http://127.0.0.1:5173');

    expect(res.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
  });

  it('허용되지 않은 Origin 에는 CORS 헤더를 붙이지 않는다', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://evil.example.com');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('없는 경로는 404 JSON 에러를 반환한다', async () => {
    const res = await request(app).get('/nope');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Route not found: GET /nope' } });
  });

  it('잘못된 JSON 본문은 400 INVALID_JSON 으로 처리한다', async () => {
    const res = await request(app).post('/health').set('Content-Type', 'application/json').send('{"broken"');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
});
