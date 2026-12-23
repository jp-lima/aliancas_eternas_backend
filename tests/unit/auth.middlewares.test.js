import { vi } from 'vitest';
import { requireRole } from '../../src/middlewares/auth.js';
import { requireTrustedOrigin } from '../../src/middlewares/origin.js';

function fakeRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function fakeReq({ method = 'POST', headers = {}, protocol = 'http', host = 'api.test' } = {}) {
  const normalized = {};
  for (const [key, value] of Object.entries(headers)) {
    normalized[key.toLowerCase()] = value;
  }

  return {
    method,
    protocol,
    get(name) {
      const key = name.toLowerCase();
      if (key === 'host') return host;
      return normalized[key];
    },
  };
}

describe('auth middlewares', () => {
  test('AUTH-MW-001: requireRole sem req.user retorna 401', () => {
    const res = fakeRes();
    const next = vi.fn();

    requireRole('ADMIN')({}, res, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('AUTH-MW-002: requireRole com role não permitida retorna 403', () => {
    const res = fakeRes();
    const next = vi.fn();

    requireRole('ADMIN')({ user: { id: 'u1', role: 'USER' } }, res, next);

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('AUTH-MW-003: requireRole com role permitida chama next', () => {
    const res = fakeRes();
    const next = vi.fn();

    requireRole('ADMIN', 'USER')({ user: { id: 'u1', role: 'ADMIN' } }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBeNull();
  });

  test('AUTH-MW-004: requireTrustedOrigin ignora GET/HEAD/OPTIONS sem Origin', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const res = fakeRes();
      const next = vi.fn();

      requireTrustedOrigin(fakeReq({ method }), res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.statusCode).toBeNull();
    }
  });

  test('AUTH-MW-005: requireTrustedOrigin bloqueia POST sem Origin e sem Referer', () => {
    const res = fakeRes();
    const next = vi.fn();

    requireTrustedOrigin(fakeReq({ method: 'POST' }), res, next);

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('AUTH-MW-006: requireTrustedOrigin valida Origin, fallback Referer e origem da API', () => {
    const allowed = [
      fakeReq({ headers: { Origin: 'http://localhost:5173' } }),
      fakeReq({ headers: { Referer: 'http://localhost:5173/login' } }),
      fakeReq({ headers: { Origin: 'http://api.test' }, host: 'api.test' }),
    ];

    for (const req of allowed) {
      const res = fakeRes();
      const next = vi.fn();
      requireTrustedOrigin(req, res, next);
      expect(res.statusCode).toBeNull();
      expect(next).toHaveBeenCalledTimes(1);
    }

    const blocked = [
      fakeReq({ headers: { Origin: 'https://evil.example' } }),
      fakeReq({ headers: { Referer: '://malformado' } }),
      fakeReq({ headers: { Origin: 'https://outro.example' } }),
    ];

    for (const req of blocked) {
      const res = fakeRes();
      const next = vi.fn();
      requireTrustedOrigin(req, res, next);
      expect(res.statusCode).toBe(403);
      expect(next).not.toHaveBeenCalled();
    }
  });
});
