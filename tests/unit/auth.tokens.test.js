import { createHash } from 'node:crypto';
import { SignJWT, decodeProtectedHeader, decodeJwt } from 'jose';
import { env } from '../../src/config/env.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from '../../src/lib/tokens.js';

const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const ISSUER = 'aliancas-eternas';
const AUDIENCE = 'aliancas-eternas-web';

async function customToken({
  payload = { role: 'USER' },
  subject = 'user-1',
  issuer = ISSUER,
  audience = AUDIENCE,
  expiration = '15m',
  signingKey = secret,
} = {}) {
  let jwt = new SignJWT(payload).setProtectedHeader({ alg: 'HS256', typ: 'JWT' });

  if (subject !== null) jwt = jwt.setSubject(subject);
  if (issuer !== null) jwt = jwt.setIssuer(issuer);
  if (audience !== null) jwt = jwt.setAudience(audience);

  jwt = jwt.setIssuedAt();

  if (expiration !== null) jwt = jwt.setExpirationTime(expiration);

  return jwt.sign(signingKey);
}

function tamper(token) {
  const last = token.at(-1);
  const replacement = last === 'A' ? 'B' : 'A';
  return token.slice(0, -1) + replacement;
}

describe('auth tokens', () => {
  test('AUTH-TOKEN-001: assina e verifica access token com claims esperados', async () => {
    const token = await signAccessToken({ id: 'user-1', role: 'USER' });
    const header = decodeProtectedHeader(token);
    const payload = decodeJwt(token);

    expect(header.alg).toBe('HS256');
    expect(payload.sub).toBe('user-1');
    expect(payload.role).toBe('USER');
    expect(payload.iss).toBe(ISSUER);
    expect(payload.aud).toBe(AUDIENCE);
    expect(typeof payload.iat).toBe('number');
    expect(typeof payload.exp).toBe('number');
    expect(payload.exp - payload.iat).toBe(15 * 60);
    expect(await verifyAccessToken(token)).toEqual({ id: 'user-1', role: 'USER' });
  });

  test('AUTH-TOKEN-002: rejeita token adulterado, aleatório, outro segredo, iss ou aud errados', async () => {
    const valid = await signAccessToken({ id: 'user-1', role: 'USER' });
    const otherSecret = new TextEncoder().encode('another-secret-with-at-least-32-characters!!');

    expect(await verifyAccessToken(tamper(valid))).toBeNull();
    expect(await verifyAccessToken('token-aleatorio')).toBeNull();
    expect(await verifyAccessToken(await customToken({ signingKey: otherSecret }))).toBeNull();
    expect(await verifyAccessToken(await customToken({ issuer: 'outro-emissor' }))).toBeNull();
    expect(await verifyAccessToken(await customToken({ audience: 'outra-audiencia' }))).toBeNull();
  });

  test('AUTH-TOKEN-003: rejeita access token expirado', async () => {
    const expiredAt = Math.floor(Date.now() / 1000) - 60;
    const token = await customToken({ expiration: expiredAt });

    expect(await verifyAccessToken(token)).toBeNull();
  });

  test('AUTH-TOKEN-004: refresh token é opaco, aleatório e hash é SHA-256 estável', () => {
    const first = generateRefreshToken();
    const second = generateRefreshToken();

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.split('.')).toHaveLength(1);

    const hash = hashRefreshToken(first);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(first);
    expect(hash).toBe(createHash('sha256').update(first).digest('hex'));
    expect(hashRefreshToken(first)).toBe(hash);
  });

  test('AUTH-TOKEN-005: rejeita JWT assinado corretamente mas sem sub ou sem role', async () => {
    const withoutSubject = await customToken({ subject: null, payload: { role: 'USER' } });
    const withoutRole = await customToken({ subject: 'user-1', payload: {} });

    expect(await verifyAccessToken(withoutSubject)).toBeNull();
    expect(await verifyAccessToken(withoutRole)).toBeNull();
  });
});
