import request from 'supertest';
import { decodeJwt } from 'jose';
import { app } from '../../src/app.js';
import {
  ACCESS_COOKIE,
  ORIGIN,
  REFRESH_COOKIE,
  createUserFixture,
  findCookie,
  isClearedCookie,
  loginViaApi,
  meRequest,
  parseSetCookies,
  prisma,
  refreshRequest,
  seedSession,
  sessionCookies,
  sha256,
  TEST_PASSWORD,
} from './helpers/auth.js';

describe('POST /auth/refresh', () => {
  test('AUTH-REFRESH-001: refresh válido rotaciona tokens e retorna user público', async () => {
    const { user, refresh: oldRefresh } = await seedSession();

    const res = await refreshRequest(oldRefresh.value);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, email: user.email, role: 'USER' });
    expect(res.body.user).not.toHaveProperty('passwordHashed');

    const cookies = sessionCookies(res);
    expect(cookies.access).toBeDefined();
    expect(cookies.refresh).toBeDefined();
    expect(cookies.refresh.value).not.toBe(oldRefresh.value);
    expect(cookies.access.attrs.path).toBe('/');
    expect(cookies.refresh.attrs.path).toBe('/auth');

    const oldRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(oldRefresh.value) },
    });
    expect(oldRow).not.toBeNull();
    expect(oldRow.revokedAt).not.toBeNull();

    const newRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(cookies.refresh.value) },
    });
    expect(newRow).not.toBeNull();
    expect(newRow.revokedAt).toBeNull();

    const me = await meRequest(cookies.access.value);
    expect(me.status).toBe(200);
  });

  test('AUTH-REFRESH-002: refresh sem cookie retorna 401 e limpa cookies', async () => {
    const res = await refreshRequest();

    expect(res.status).toBe(401);
    expect(isClearedCookie(findCookie(res, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(res, REFRESH_COOKIE))).toBe(true);
    expect(await prisma.refreshToken.count()).toBe(0);
  });

  test('AUTH-REFRESH-003: refresh token desconhecido retorna 401 e não revoga sessões ativas', async () => {
    const { user, refresh } = await seedSession();

    const res = await refreshRequest('token-desconhecido');

    expect(res.status).toBe(401);
    expect(isClearedCookie(findCookie(res, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(res, REFRESH_COOKIE))).toBe(true);

    const active = await prisma.refreshToken.count({
      where: { userId: user.id, revokedAt: null },
    });
    expect(active).toBe(1);

    const stillValid = await refreshRequest(refresh.value);
    expect(stillValid.status).toBe(200);
  });

  test('AUTH-REFRESH-004: refresh expirado retorna 401 sem revogar outra sessão ativa', async () => {
    const { user, refresh } = await seedSession();
    const second = await loginViaApi(user.email, TEST_PASSWORD);

    await prisma.refreshToken.update({
      where: { tokenHash: sha256(refresh.value) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const expiredRes = await refreshRequest(refresh.value);
    expect(expiredRes.status).toBe(401);
    expect(isClearedCookie(findCookie(expiredRes, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(expiredRes, REFRESH_COOKIE))).toBe(true);

    const secondRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(second.refresh.value) },
    });
    expect(secondRow.revokedAt).toBeNull();

    const secondRes = await refreshRequest(second.refresh.value);
    expect(secondRes.status).toBe(200);
  });

  test('AUTH-REFRESH-005: reuso de token revogado revoga todas as sessões do usuário', async () => {
    const user = await createUserFixture({
      email: 'maria@example.com',
    });
    const first = await loginViaApi(user.email, TEST_PASSWORD);
    const second = await loginViaApi(user.email, TEST_PASSWORD);

    const rotated = await refreshRequest(first.refresh.value);
    expect(rotated.status).toBe(200);
    const newRefresh = sessionCookies(rotated).refresh;

    const replay = await refreshRequest(first.refresh.value);
    expect(replay.status).toBe(401);
    expect(isClearedCookie(findCookie(replay, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(replay, REFRESH_COOKIE))).toBe(true);

    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);

    expect((await refreshRequest(newRefresh.value)).status).toBe(401);
    expect((await refreshRequest(second.refresh.value)).status).toBe(401);
  });

  test('AUTH-REFRESH-006: refresh não persiste token em texto puro', async () => {
    const { user, refresh: oldRefresh } = await seedSession();

    const rotated = await refreshRequest(oldRefresh.value);
    expect(rotated.status).toBe(200);
    const newRefresh = sessionCookies(rotated).refresh.value;

    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows.some((row) => row.tokenHash === sha256(newRefresh))).toBe(true);
    expect(rows.every((row) => row.tokenHash !== newRefresh)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(newRefresh);
  });

  test('AUTH-REFRESH-007: refresh usa o role atual do banco no novo access token', async () => {
    const { user, access, refresh } = await seedSession();

    expect(decodeJwt(access.value).role).toBe('USER');
    await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });

    const res = await refreshRequest(refresh.value);

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('ADMIN');

    const newAccess = sessionCookies(res).access.value;
    const payload = decodeJwt(newAccess);
    expect(payload.sub).toBe(user.id);
    expect(payload.role).toBe('ADMIN');
  });

  test('AUTH-REFRESH-008: dois refresh simultâneos derrubam a sessão (sem dois sucessos)', async () => {
    const { user, refresh } = await seedSession();

    const [first, second] = await Promise.all([
      refreshRequest(refresh.value),
      refreshRequest(refresh.value),
    ]);

    const statuses = [first.status, second.status];
    expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(1);
    expect(statuses).toContain(401);

    const active = await prisma.refreshToken.count({
      where: { userId: user.id, revokedAt: null },
    });
    expect(active).toBe(0);

    for (const res of [first, second]) {
      const cookie = findCookie(res, REFRESH_COOKIE);
      if (cookie && cookie.value) {
        expect((await refreshRequest(cookie.value)).status).toBe(401);
      }
    }
  });

  test('AUTH-REFRESH-009: resposta 401 não vaza o token enviado nem tokenHash', async () => {
    const raw = 'token-invalido-super-secreto';

    const res = await refreshRequest(raw);

    expect(res.status).toBe(401);
    expect(isClearedCookie(findCookie(res, ACCESS_COOKIE))).toBe(true);
    expect(isClearedCookie(findCookie(res, REFRESH_COOKIE))).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(raw);
    expect(JSON.stringify(res.body)).not.toContain('tokenHash');
  });

  test('AUTH-REFRESH-010: Content-Type não-JSON retorna 415 sem rotacionar', async () => {
    const { user, refresh } = await seedSession();

    const res = await request(app)
      .post('/auth/refresh')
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
