import { REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from '../../lib/cookies.js';
import { HttpError } from '../../lib/http-error.js';
import * as authService from './auth.service.js';

export async function register(req, res) {
  const result = await authService.register(req.body);
  setAuthCookies(res, result);
  res.status(201).json({ user: result.user });
}

export async function login(req, res) {
  const result = await authService.login(req.body.email, req.body.password);
  setAuthCookies(res, result);
  res.json({ user: result.user });
}

export async function refresh(req, res) {
  const rawToken = req.cookies?.[REFRESH_COOKIE];

  if (!rawToken) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Não autorizado' });
  }

  try {
    const result = await authService.rotateRefreshToken(rawToken);
    setAuthCookies(res, result);
    res.json({ user: result.user });
  } catch (err) {
    if (err instanceof HttpError) {
      clearAuthCookies(res);
      return res.status(err.status).json({ error: err.message });
    }
    throw err;
  }
}

export async function logout(req, res) {
  const rawToken = req.cookies?.[REFRESH_COOKIE];
  await authService.logout(rawToken);
  clearAuthCookies(res);
  res.status(204).end();
}

export async function me(req, res) {
  const user = await authService.getUserById(req.user.id);
  res.json({ user });
}
