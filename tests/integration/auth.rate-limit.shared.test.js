import request from 'supertest';
import { app } from '../../src/app.js';
import { ORIGIN } from './helpers/auth.js';

describe('Rate limit de auth (contador compartilhado)', () => {
  test('AUTH-RATE-004: login e register somam no mesmo contador; a 21ª recebe 429', async () => {
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app).post('/auth/login').set('Origin', ORIGIN).send({});
      expect(res.status).toBe(400);
    }

    for (let i = 0; i < 10; i += 1) {
      const res = await request(app).post('/auth/register').set('Origin', ORIGIN).send({});
      expect(res.status).toBe(400);
    }

    const limited = await request(app).post('/auth/login').set('Origin', ORIGIN).send({});
    expect(limited.status).toBe(429);
  });
});
