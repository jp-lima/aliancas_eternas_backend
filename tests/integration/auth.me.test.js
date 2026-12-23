import { SignJWT } from 'jose';
import request from 'supertest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import {
  ACCESS_COOKIE,
  meRequest,
  prisma,
  seedSession,
} from './helpers/auth.js';

const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

async function expiredAccessToken(userId) {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({ role: 'USER' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer('aliancas-eternas')
    .setAudience('aliancas-eternas-web')
    .setIssuedAt(now - 3600)
    .setExpirationTime(now - 60)
    .sign(secret);
}

describe('GET /auth/me', () => {
  test('AUTH-ME-001: usuário autenticado obtém perfil público', async () => {
    const { user, access } = await seedSession({
      name: 'Maria Silva',
      birthday: new Date('1995-08-20T00:00:00.000Z'),
      gender: 'F',
      phone: '11999999999',
    });

    const res = await meRequest(access.value);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: user.id,
      email: 'maria@example.com',
      name: 'Maria Silva',
      gender: 'F',
      birthday: '1995-08-20',
      phone: '11999999999',
      role: 'USER',
    });
    expect(res.body.user).not.toHaveProperty('passwordHashed');
  });

  test('AUTH-ME-002: sem cookie de access retorna 401', async () => {
    const res = await meRequest();

    expect(res.status).toBe(401);
  });

  test('AUTH-ME-003: access token malformado, adulterado ou expirado retorna 401', async () => {
    const { user, access } = await seedSession();
    const token = access.value;
    const tampered = token.slice(0, -1) + (token.at(-1) === 'A' ? 'B' : 'A');
    const expired = await expiredAccessToken(user.id);

    expect((await meRequest('token-malformado')).status).toBe(401);
    expect((await meRequest(tampered)).status).toBe(401);
    expect((await meRequest(expired)).status).toBe(401);
  });

  test('AUTH-ME-004: token válido de usuário removido do banco retorna 401', async () => {
    const { user, access } = await seedSession();

    await prisma.user.delete({ where: { id: user.id } });

    const res = await meRequest(access.value);
    expect(res.status).toBe(401);
  });

  test('AUTH-ME-005: role retornada vem do banco e não do payload antigo do token', async () => {
    const { user, access } = await seedSession();

    await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });

    const res = await meRequest(access.value);

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('ADMIN');
  });

  test('AUTH-ME-006: método seguro não exige Origin nem Referer', async () => {
    const { access } = await seedSession();

    const res = await request(app)
      .get('/auth/me')
      .set('Cookie', `${ACCESS_COOKIE}=${access.value}`);

    expect(res.status).toBe(200);
  });
});
