import request from 'supertest';
import { app } from '../../src/app.js';
import {
  ACCESS_COOKIE,
  ORIGIN,
  REFRESH_COOKIE,
  findCookie,
  logoutRequest,
  parseSetCookies,
  prisma,
  refreshRequest,
  registerPayload,
  seedSession,
  TEST_PASSWORD,
} from './helpers/auth.js';

describe('Origin e CORS no fluxo de auth', () => {
  test('AUTH-ORIGIN-001: Origin inválida bloqueia mutação antes do controller', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Origin', 'https://evil.example')
      .send({});

    expect(res.status).toBe(403);
    expect(findCookie(res, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeUndefined();
    expect(await prisma.user.count()).toBe(0);
  });

  test('AUTH-ORIGIN-002: mutação sem Origin e sem Referer retorna 403', async () => {
    const res = await request(app).post('/auth/register').send(registerPayload());

    expect(res.status).toBe(403);
    expect(await prisma.user.count()).toBe(0);
  });

  test('AUTH-ORIGIN-003: Referer confiável é aceito como fallback', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Referer', `${ORIGIN}/login`)
      .send({ email: 'naoexiste@example.com', password: TEST_PASSWORD });

    expect(res.status).toBe(401);
  });

  test('AUTH-ORIGIN-004: Referer malformado retorna 403', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Referer', '://malformado')
      .send({ email: 'maria@example.com', password: TEST_PASSWORD });

    expect(res.status).toBe(403);
  });

  test('AUTH-ORIGIN-005: origem da própria API é aceita', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Host', 'api.test')
      .set('Origin', 'http://api.test')
      .send({});

    expect(res.status).toBe(400);
  });

  test('AUTH-ORIGIN-006: Origin exigido também em refresh e logout', async () => {
    const { user, refresh } = await seedSession();

    const refreshRes = await refreshRequest(refresh.value, {
      origin: 'https://evil.example',
    });
    expect(refreshRes.status).toBe(403);
    expect(parseSetCookies(refreshRes)).toHaveLength(0);

    const logoutRes = await logoutRequest(refresh.value, {
      origin: 'https://evil.example',
    });
    expect(logoutRes.status).toBe(403);
    expect(parseSetCookies(logoutRes)).toHaveLength(0);

    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].revokedAt).toBeNull();
  });

  test('AUTH-ORIGIN-007: CORS libera FRONTEND_URL com credenciais', async () => {
    const res = await request(app).get('/auth/me').set('Origin', ORIGIN);

    expect(res.status).toBe(401);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});
