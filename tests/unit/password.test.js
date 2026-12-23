import { hashPassword, verifyPassword } from '../../src/lib/password.js';

describe('auth password', () => {
  test('AUTH-PASS-001: hash não é senha pura, verifica senha correta e rejeita errada', async () => {
    const password = 'senha-forte-123';
    const hash = await hashPassword(password);

    expect(hash).not.toBe(password);
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, password)).toBe(true);
    expect(await verifyPassword(hash, 'senha-errada')).toBe(false);
  });

  test('AUTH-PASS-002: salt aleatório gera hashes diferentes para a mesma senha', async () => {
    const password = 'senha-forte-123';
    const first = await hashPassword(password);
    const second = await hashPassword(password);

    expect(first).not.toBe(second);
    expect(await verifyPassword(first, password)).toBe(true);
    expect(await verifyPassword(second, password)).toBe(true);
  });

  test('AUTH-PASS-003: hash corrompido/inválido retorna false sem lançar', async () => {
    await expect(verifyPassword('nao-e-um-hash-argon2', 'senha')).resolves.toBe(false);
  });
});
