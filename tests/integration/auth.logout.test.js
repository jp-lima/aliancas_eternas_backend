import request from 'supertest';
import { app } from '../../src/app.js';
import {
  ACCESS_COOKIE,
  ORIGIN,
  REFRESH_COOKIE,
  createUserFixture,
  findCookie,
  isClearedCookie,
  loginViaApi,
  logoutRequest,
  parseSetCookies,
  prisma,
  refreshRequest,
  seedSession,
  sha256,
  TEST_PASSWORD,
} from './helpers/auth.js';

describe('POST /auth/logout', () => {
  test('AUTH-LOGOUT-001: logout com sessão válida retorna 204, limpa cookies e revoga refresh', async () => {
    const user = await createUserFixture({ email: 'maria@example.com' });
    const agent = request.agent(app);

    const loginRes = await agent
      .post('/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASSWORD });
    expect(loginRes.status).toBe(200);
    const oldRefresh = findCookie(loginRes, REFRESH_COOKIE).value;

    const logoutRes = await agent.post('/auth/logout').set('Origin', ORIGIN);

    expect(logoutRes.status).toBe(204);
    expect(logoutRes.text).toBe('');
    expect(isClearedCookie(findCookie(logoutRes, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(logoutRes, REFRESH_COOKIE))).toBe(true);

    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(oldRefresh) },
    });
    expect(row.revokedAt).not.toBeNull();

    const meAfter = await agent.get('/auth/me');
    expect(meAfter.status).toBe(401);

    const refreshAfter = await refreshRequest(oldRefresh);
    expect(refreshAfter.status).toBe(401);
  });

  test('AUTH-LOGOUT-002: logout sem cookie retorna 204 e limpa cookies', async () => {
    const res = await logoutRequest();

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(isClearedCookie(findCookie(res, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(res, REFRESH_COOKIE))).toBe(true);
  });

  test('AUTH-LOGOUT-003: logout com refresh desconhecido retorna 204 e limpa cookies', async () => {
    const res = await logoutRequest('refresh-desconhecido');

    expect(res.status).toBe(204);
    expect(isClearedCookie(findCookie(res, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(res, REFRESH_COOKIE))).toBe(true);
  });

  test('AUTH-LOGOUT-004: logout revoga somente a sessão atual', async () => {
    const user = await createUserFixture({ email: 'maria@example.com' });
    const first = await loginViaApi(user.email, TEST_PASSWORD);
    const second = await loginViaApi(user.email, TEST_PASSWORD);

    const res = await logoutRequest(first.refresh.value);
    expect(res.status).toBe(204);

    const firstRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(first.refresh.value) },
    });
    expect(firstRow.revokedAt).not.toBeNull();

    const secondRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(second.refresh.value) },
    });
    expect(secondRow.revokedAt).toBeNull();

    const stillActive = await refreshRequest(second.refresh.value);
    expect(stillActive.status).toBe(200);
  });

  test('AUTH-LOGOUT-005: logout repetido com o mesmo cookie é idempotente', async () => {
    const { refresh } = await seedSession();

    const first = await logoutRequest(refresh.value);
    const second = await logoutRequest(refresh.value);

    expect(first.status).toBe(204);
    expect(second.status).toBe(204);
    expect(isClearedCookie(findCookie(first, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(first, REFRESH_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(second, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(second, REFRESH_COOKIE))).toBe(true);

    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refresh.value) },
    });
    expect(row.revokedAt).not.toBeNull();
  });

  test('AUTH-LOGOUT-006: Content-Type não-JSON retorna 415 sem revogar sessão', async () => {
    const { user, refresh } = await seedSession();

    const res = await request(app)
      .post('/auth/logout')
      .set('Origin', ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${refresh.value}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(res.status).toBe(415);
    expect(parseSetCookies(res)).toHaveLength(0);

    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].revokedAt).toBeNull();
  });
});
