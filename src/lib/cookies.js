import { env } from '../config/env.js';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

function baseOptions(path) {
  const options = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path,
  };

  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }

  return options;
}

export function setAuthCookies(res, { accessToken, refreshToken }) {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseOptions('/'),
    maxAge: env.ACCESS_TOKEN_TTL_MINUTES * MS_PER_MINUTE,
  });

  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseOptions('/auth'),
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY,
  });
}

export function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, baseOptions('/'));
  res.clearCookie(REFRESH_COOKIE, baseOptions('/auth'));
}
