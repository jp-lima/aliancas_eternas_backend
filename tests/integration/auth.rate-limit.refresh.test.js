import { refreshRequest } from './helpers/auth.js';

describe('Rate limit de auth (refresh)', () => {
  test('AUTH-RATE-003: 60 requisições de refresh por IP; a 61ª recebe 429', async () => {
    for (let i = 0; i < 60; i += 1) {
      const res = await refreshRequest();
      expect(res.status).toBe(401);
    }

    const limited = await refreshRequest();
    expect(limited.status).toBe(429);
  });
});
