import { createHash } from 'node:crypto';
import argon2 from 'argon2';
import request from 'supertest';
import { app } from '../../../src/app.js';
import { env } from '../../../src/config/env.js';
import { prisma } from './prisma.js';

export { prisma };

export const ORIGIN = env.FRONTEND_URL;
export const TEST_PASSWORD = 'senha-forte-123';
export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

export function registerPayload(overrides = {}) {
  return {
    name: 'Maria',
    email: 'maria@example.com',
    password: TEST_PASSWORD,
    ...overrides,
  };
}

export function authPost(path, { cookie, body, headers } = {}) {
  let req = request(app).post(path).set('Origin', ORIGIN);

  if (cookie) req = req.set('Cookie', cookie);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }
  if (body !== undefined) req = req.send(body);

  return req;
}

export function parseSetCookies(res) {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];

  const headers = Array.isArray(raw) ? raw : [raw];

  return headers.map((header) => {
    const parts = header.split(';').map((part) => part.trim());
    const first = parts[0];
    const eq = first.indexOf('=');
    const name = eq === -1 ? first : first.slice(0, eq);
    const value = eq === -1 ? '' : first.slice(eq + 1);

    const attrs = {};
    for (const part of parts.slice(1)) {
      const i = part.indexOf('=');
      if (i === -1) {
        attrs[part.toLowerCase()] = true;
      } else {
        attrs[part.slice(0, i).toLowerCase()] = part.slice(i + 1);
      }
    }

    return { name, value, attrs, header };
  });
}

export function findCookie(res, name) {
  return parseSetCookies(res).find((cookie) => cookie.name === name);
}

export function cookieHeader(...cookies) {
  return cookies
    .filter(Boolean)
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

export function sessionCookies(res) {
  const access = findCookie(res, ACCESS_COOKIE);
  const refresh = findCookie(res, REFRESH_COOKIE);

  return {
    access,
    refresh,
    header: cookieHeader(access, refresh),
  };
}

export function isClearedCookie(cookie) {
  if (!cookie || cookie.value !== '') return false;

  const maxAge = cookie.attrs['max-age'];
  if (maxAge !== undefined && Number(maxAge) <= 0) return true;

  const expires = cookie.attrs.expires;
  if (!expires) return false;

  const timestamp = Date.parse(expires);
  return !Number.isNaN(timestamp) && timestamp <= Date.now();
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export async function registerViaApi(overrides = {}) {
  const payload = registerPayload(overrides);
  const res = await authPost('/auth/register', { body: payload });
  const cookies = sessionCookies(res);

  return { res, payload, ...cookies };
}

export async function loginViaApi(email, password = TEST_PASSWORD) {
  const res = await authPost('/auth/login', { body: { email, password } });
  const cookies = sessionCookies(res);

  return { res, ...cookies };
}

export async function createUserFixture({
  email = 'maria@example.com',
  password = TEST_PASSWORD,
  role = 'USER',
  name = 'Maria',
  gender = null,
  birthday = null,
  phone = null,
  cpf = null,
} = {}) {
  const passwordHashed = await argon2.hash(password);

  return prisma.user.create({
    data: {
      email,
      passwordHashed,
      name,
      role,
      gender,
      birthday,
      phone,
      cpf,
    },
  });
}

export async function seedSession(userOverrides = {}, { password = TEST_PASSWORD } = {}) {
  const user = await createUserFixture({ ...userOverrides, password });
  const login = await loginViaApi(user.email, password);

  return { user, login, access: login.access, refresh: login.refresh };
}

export function refreshRequest(rawToken, { headers, origin = ORIGIN } = {}) {
  let req = request(app).post('/auth/refresh');

  if (origin !== null) req = req.set('Origin', origin);
  if (rawToken) req = req.set('Cookie', `${REFRESH_COOKIE}=${rawToken}`);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return req;
}

export function logoutRequest(rawToken, { headers, origin = ORIGIN } = {}) {
  let req = request(app).post('/auth/logout');

  if (origin !== null) req = req.set('Origin', origin);
  if (rawToken) req = req.set('Cookie', `${REFRESH_COOKIE}=${rawToken}`);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return req;
}

export function meRequest(accessToken, { headers } = {}) {
  let req = request(app).get('/auth/me');

  if (accessToken) req = req.set('Cookie', `${ACCESS_COOKIE}=${accessToken}`);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return req;
}
