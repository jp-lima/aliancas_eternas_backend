import { vi } from 'vitest';
import { clearAuthCookies, setAuthCookies } from '../../src/lib/cookies.js';

function fakeRes() {
  const cookies = [];
  const clears = [];

  return {
    cookies,
    clears,
    cookie(name, value, options) {
      cookies.push({ name, value, options });
    },
    clearCookie(name, options) {
      clears.push({ name, options });
    },
  };
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

describe('auth cookies', () => {
  test('AUTH-COOKIE-001: setAuthCookies em ambiente não-produção', () => {
    const res = fakeRes();

    setAuthCookies(res, { accessToken: 'access-a', refreshToken: 'refresh-r' });

    const access = res.cookies.find((c) => c.name === 'access_token');
    const refresh = res.cookies.find((c) => c.name === 'refresh_token');

    expect(access).toBeDefined();
    expect(access.value).toBe('access-a');
    expect(access.options).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 15 * MINUTE,
    });
    expect(access.options).not.toHaveProperty('domain');

    expect(refresh).toBeDefined();
    expect(refresh.value).toBe('refresh-r');
    expect(refresh.options).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/auth',
      maxAge: 30 * DAY,
    });
    expect(refresh.options).not.toHaveProperty('domain');
  });

  test('AUTH-COOKIE-002: clearAuthCookies limpa ambos com opções base iguais', () => {
    const res = fakeRes();

    clearAuthCookies(res);

    expect(res.clears).toHaveLength(2);

    const access = res.clears.find((c) => c.name === 'access_token');
    const refresh = res.clears.find((c) => c.name === 'refresh_token');

    expect(access.options).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
    expect(access.options).not.toHaveProperty('domain');

    expect(refresh.options).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/auth',
    });
    expect(refresh.options).not.toHaveProperty('domain');
  });

  test('AUTH-COOKIE-003: secure=true e domain em produção com COOKIE_DOMAIN', async () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_DOMAIN = 'example.com';
    vi.resetModules();

    try {
      const { setAuthCookies: setProd, clearAuthCookies: clearProd } = await import(
        '../../src/lib/cookies.js'
      );
      const res = fakeRes();

      setProd(res, { accessToken: 'a', refreshToken: 'r' });
      clearProd(res);

      for (const cookie of [...res.cookies, ...res.clears]) {
        expect(cookie.options.secure).toBe(true);
        expect(cookie.options.domain).toBe('example.com');
      }
    } finally {
      process.env.NODE_ENV = 'test';
      delete process.env.COOKIE_DOMAIN;
      vi.resetModules();
    }
  });
});
