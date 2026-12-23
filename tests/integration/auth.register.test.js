import argon2 from 'argon2';
import request from 'supertest';
import { app } from '../../src/app.js';
import {
  ACCESS_COOKIE,
  ORIGIN,
  REFRESH_COOKIE,
  authPost,
  createUserFixture,
  findCookie,
  meRequest,
  parseSetCookies,
  prisma,
  refreshRequest,
  registerPayload,
  registerViaApi,
  sessionCookies,
  sha256,
  TEST_PASSWORD,
} from './helpers/auth.js';

describe('POST /auth/register', () => {
  test('AUTH-REGISTER-001: registro válido completo + auto-login', async () => {
    const payload = {
      name: 'Maria Silva',
      email: '  Maria@Example.COM  ',
      password: TEST_PASSWORD,
      gender: 'F',
      birthday: '1995-08-20',
      phone: '11999999999',
      cpf: '12345678901',
    };

    const res = await authPost('/auth/register', { body: payload });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'maria@example.com',
      name: 'Maria Silva',
      gender: 'F',
      birthday: '1995-08-20',
      phone: '11999999999',
      cpf: '12345678901',
      role: 'USER',
    });
    expect(res.body.user).not.toHaveProperty('passwordHashed');

    const cookies = sessionCookies(res);
    expect(cookies.access).toBeDefined();
    expect(cookies.refresh).toBeDefined();

    expect(cookies.access.attrs.httponly).toBe(true);
    expect(cookies.access.attrs.samesite).toBe('Lax');
    expect(cookies.access.attrs.path).toBe('/');
    expect(Number(cookies.access.attrs['max-age'])).toBe(15 * 60);
    expect(cookies.access.attrs.secure).toBeUndefined();
    expect(cookies.access.attrs.domain).toBeUndefined();

    expect(cookies.refresh.attrs.httponly).toBe(true);
    expect(cookies.refresh.attrs.samesite).toBe('Lax');
    expect(cookies.refresh.attrs.path).toBe('/auth');
    expect(Number(cookies.refresh.attrs['max-age'])).toBe(30 * 24 * 60 * 60);
    expect(cookies.refresh.attrs.secure).toBeUndefined();
    expect(cookies.refresh.attrs.domain).toBeUndefined();

    const user = await prisma.user.findUnique({ where: { email: 'maria@example.com' } });
    expect(user).toBeTruthy();
    expect(user.passwordHashed).not.toBe(payload.password);
    expect(user.passwordHashed).toMatch(/^\$argon2id\$/);
    expect(await argon2.verify(user.passwordHashed, payload.password)).toBe(true);

    const storedTokens = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(storedTokens).toHaveLength(1);
    expect(storedTokens[0].tokenHash).toBe(sha256(cookies.refresh.value));
    expect(storedTokens[0].tokenHash).not.toBe(cookies.refresh.value);
    expect(storedTokens[0].revokedAt).toBeNull();
    expect(storedTokens[0].expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);

    const me = await meRequest(cookies.access.value);
    expect(me.status).toBe(200);
  });

  test('AUTH-REGISTER-002: registro válido mínimo (apenas obrigatórios)', async () => {
    const res = await authPost('/auth/register', { body: registerPayload() });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      name: 'Maria',
      email: 'maria@example.com',
      gender: null,
      birthday: null,
      phone: null,
      cpf: null,
      role: 'USER',
    });
    expect(res.body.user).not.toHaveProperty('passwordHashed');
    expect(findCookie(res, ACCESS_COOKIE)).toBeDefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeDefined();
  });

  test('AUTH-REGISTER-003: email duplicado exato retorna 409 sem criar sessão', async () => {
    await createUserFixture({ email: 'maria@example.com' });

    const res = await authPost('/auth/register', {
      body: registerPayload({ email: 'maria@example.com' }),
    });

    expect(res.status).toBe(409);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.refreshToken.count()).toBe(0);
    expect(findCookie(res, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeUndefined();
  });

  test('AUTH-REGISTER-004: email duplicado após normalização retorna 409', async () => {
    await createUserFixture({ email: 'maria@example.com' });

    const res = await authPost('/auth/register', {
      body: registerPayload({ email: '  MARIA@EXAMPLE.COM  ' }),
    });

    expect(res.status).toBe(409);
    expect(await prisma.user.count()).toBe(1);
  });

  test('AUTH-REGISTER-005: tentativa de auto-promoção via role é ignorada', async () => {
    const res = await authPost('/auth/register', {
      body: {
        ...registerPayload(),
        role: 'ADMIN',
        isAdmin: true,
      },
    });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('USER');
    expect(res.body.user).not.toHaveProperty('isAdmin');

    const user = await prisma.user.findUnique({ where: { email: 'maria@example.com' } });
    expect(user.role).toBe('USER');
  });

  test('AUTH-REGISTER-006: body ausente ou com obrigatórios faltando retorna 400', async () => {
    const bodies = [
      {},
      { name: 'Maria' },
      { name: 'Maria', email: 'maria@example.com' },
      { name: 'Maria', password: TEST_PASSWORD },
    ];

    for (const body of bodies) {
      const res = await authPost('/auth/register', { body });
      expect(res.status).toBe(400);
      expect(findCookie(res, ACCESS_COOKIE)).toBeUndefined();
      expect(findCookie(res, REFRESH_COOKIE)).toBeUndefined();
    }

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.refreshToken.count()).toBe(0);
  });

  test('AUTH-REGISTER-007: limites de validação no HTTP retornam 400', async () => {
    const invalidPayloads = [
      registerPayload({ name: 'A' }),
      registerPayload({ name: 'A'.repeat(101) }),
      registerPayload({ password: 'a'.repeat(7) }),
      registerPayload({ password: 'a'.repeat(129) }),
      registerPayload({ email: 'invalido' }),
      registerPayload({ birthday: '20/08/1995' }),
      registerPayload({ gender: 'g'.repeat(31) }),
      registerPayload({ phone: '1'.repeat(21) }),
      registerPayload({ cpf: '1'.repeat(15) }),
    ];

    for (const body of invalidPayloads) {
      const res = await authPost('/auth/register', { body });
      expect(res.status).toBe(400);
    }

    expect(await prisma.user.count()).toBe(0);
  });

  test('AUTH-REGISTER-008: campos opcionais null e omitidos são aceitos', async () => {
    const withNulls = await authPost('/auth/register', {
      body: {
        ...registerPayload({ email: 'null@example.com' }),
        gender: null,
        birthday: null,
        phone: null,
        cpf: null,
      },
    });

    expect(withNulls.status).toBe(201);
    expect(withNulls.body.user).toMatchObject({
      gender: null,
      birthday: null,
      phone: null,
      cpf: null,
    });

    const omitted = await authPost('/auth/register', {
      body: registerPayload({ email: 'omitted@example.com' }),
    });

    expect(omitted.status).toBe(201);
    expect(omitted.body.user).toMatchObject({
      gender: null,
      birthday: null,
      phone: null,
      cpf: null,
    });
  });

  test('AUTH-REGISTER-009: Content-Type não-JSON retorna 415 sem criar usuário/sessão', async () => {
    const res = await request(app)
      .post('/auth/register')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('name=Maria&email=form%40example.com&password=senha-forte-123');

    expect(res.status).toBe(415);
    expect(await prisma.user.count()).toBe(0);
    expect(findCookie(res, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeUndefined();
  });

  test('AUTH-REGISTER-010: cookie de sessão do registro permite refresh', async () => {
    const registered = await registerViaApi();

    expect(registered.res.status).toBe(201);
    expect(registered.refresh).toBeDefined();

    const refreshRes = await refreshRequest(registered.refresh.value);

    expect(refreshRes.status).toBe(200);
    const newCookies = sessionCookies(refreshRes);
    expect(newCookies.refresh.value).not.toBe(registered.refresh.value);

    const oldRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(registered.refresh.value) },
    });
    expect(oldRow.revokedAt).not.toBeNull();
  });
});
