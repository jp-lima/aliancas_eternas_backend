import request from 'supertest';
import { app } from '../../src/app.js';
import {
  ACCESS_COOKIE,
  ORIGIN,
  REFRESH_COOKIE,
  authPost,
  createUserFixture,
  findCookie,
  loginViaApi,
  meRequest,
  parseSetCookies,
  prisma,
  sha256,
  TEST_PASSWORD,
  sessionCookies,
} from './helpers/auth.js';

describe('POST /auth/login', () => {
  test('AUTH-LOGIN-001: login válido retorna user público e cookies de sessão', async () => {
    const user = await createUserFixture({
      email: 'maria@example.com',
      birthday: new Date('1995-08-20T00:00:00.000Z'),
    });

    const login = await loginViaApi(user.email, TEST_PASSWORD);

    expect(login.res.status).toBe(200);
    expect(login.res.body.user).toMatchObject({
      id: user.id,
      email: 'maria@example.com',
      name: 'Maria',
      birthday: '1995-08-20',
      role: 'USER',
    });
    expect(login.res.body.user).not.toHaveProperty('passwordHashed');

    expect(login.access).toBeDefined();
    expect(login.refresh).toBeDefined();
    expect(login.access.attrs.httponly).toBe(true);
    expect(login.access.attrs.samesite).toBe('Lax');
    expect(login.access.attrs.path).toBe('/');
    expect(login.refresh.attrs.httponly).toBe(true);
    expect(login.refresh.attrs.samesite).toBe('Lax');
    expect(login.refresh.attrs.path).toBe('/auth');

    const tokens = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(tokens).toHaveLength(1);
    expect(tokens[0].tokenHash).toBe(sha256(login.refresh.value));
    expect(tokens[0].tokenHash).not.toBe(login.refresh.value);

    const me = await meRequest(login.access.value);
    expect(me.status).toBe(200);
  });

  test('AUTH-LOGIN-002: email com caixa e espaços encontra usuário normalizado', async () => {
    await createUserFixture({ email: 'maria@example.com' });

    const login = await loginViaApi('  MARIA@EXAMPLE.COM  ', TEST_PASSWORD);

    expect(login.res.status).toBe(200);
    expect(login.res.body.user.email).toBe('maria@example.com');
  });

  test('AUTH-LOGIN-003: senha incorreta retorna 401 sem sessão', async () => {
    await createUserFixture({ email: 'maria@example.com' });

    const login = await loginViaApi('maria@example.com', 'senha-errada');

    expect(login.res.status).toBe(401);
    expect(findCookie(login.res, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(login.res, REFRESH_COOKIE)).toBeUndefined();
    expect(await prisma.refreshToken.count()).toBe(0);
  });

  test('AUTH-LOGIN-004: email inexistente retorna 401 sem sessão', async () => {
    const login = await loginViaApi('naoexiste@example.com', TEST_PASSWORD);

    expect(login.res.status).toBe(401);
    expect(findCookie(login.res, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(login.res, REFRESH_COOKIE)).toBeUndefined();
    expect(await prisma.refreshToken.count()).toBe(0);
  });

  test('AUTH-LOGIN-005: validação de body inválido retorna 400', async () => {
    const bodies = [
      {},
      { email: 'maria@example.com' },
      { password: TEST_PASSWORD },
      { email: 'invalido', password: TEST_PASSWORD },
      { email: 'maria@example.com', password: '' },
      { email: 'maria@example.com', password: 'a'.repeat(129) },
    ];

    for (const body of bodies) {
      const res = await authPost('/auth/login', { body });
      expect(res.status).toBe(400);
      expect(findCookie(res, ACCESS_COOKIE)).toBeUndefined();
      expect(findCookie(res, REFRESH_COOKIE)).toBeUndefined();
    }

    expect(await prisma.refreshToken.count()).toBe(0);
  });

  test('AUTH-LOGIN-006: respostas de login não expõem passwordHashed', async () => {
    const user = await createUserFixture({ email: 'maria@example.com' });

    const ok = await loginViaApi(user.email, TEST_PASSWORD);
    expect(ok.res.status).toBe(200);
    expect(ok.res.body.user).not.toHaveProperty('passwordHashed');
    expect(JSON.stringify(ok.res.body)).not.toContain('passwordHashed');
    expect(JSON.stringify(ok.res.body)).not.toContain('$argon2');

    const wrong = await loginViaApi(user.email, 'senha-errada');
    expect(wrong.res.status).toBe(401);
    expect(JSON.stringify(wrong.res.body)).not.toContain('passwordHashed');
    expect(JSON.stringify(wrong.res.body)).not.toContain('$argon2');
  });

  test('AUTH-LOGIN-007: Content-Type não-JSON retorna 415 sem autenticar', async () => {
    await createUserFixture({ email: 'maria@example.com' });

    const res = await request(app)
      .post('/auth/login')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(`email=maria%40example.com&password=${TEST_PASSWORD}`);

    expect(res.status).toBe(415);
    expect(findCookie(res, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeUndefined();
    expect(await prisma.refreshToken.count()).toBe(0);
  });
});
