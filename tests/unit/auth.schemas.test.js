import { loginSchema, registerSchema } from '../../src/modules/auth/auth.schemas.js';

const validRegister = {
  name: 'Maria',
  email: 'maria@example.com',
  password: 'senha-forte-123',
};

describe('auth schemas', () => {
  test('AUTH-SCHEMA-001: registro mínimo válido, sem role e sem opcionais', () => {
    const result = registerSchema.safeParse(validRegister);

    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty('role');
    expect(result.data.gender).toBeUndefined();
    expect(result.data.birthday).toBeUndefined();
    expect(result.data.phone).toBeUndefined();
    expect(result.data.cpf).toBeUndefined();
  });

  test('AUTH-SCHEMA-002: name faz trim e respeita limites 2–100', () => {
    expect(registerSchema.safeParse({ ...validRegister, name: ' A ' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, name: 'AB' }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, name: 'A'.repeat(100) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, name: 'A'.repeat(101) }).success).toBe(false);
  });

  test('AUTH-SCHEMA-003: email normaliza trim/lowercase e valida formato', () => {
    const normalized = registerSchema.safeParse({
      ...validRegister,
      email: '  Maria@Example.COM  ',
    });

    expect(normalized.success).toBe(true);
    expect(normalized.data.email).toBe('maria@example.com');

    expect(registerSchema.safeParse({ ...validRegister, email: 'invalido' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, email: 'maria@' }).success).toBe(false);
  });

  test('AUTH-SCHEMA-004: limites de password no registro (8–128) e no login (1–128)', () => {
    expect(registerSchema.safeParse({ ...validRegister, password: 'a'.repeat(7) }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, password: 'a'.repeat(8) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, password: 'a'.repeat(128) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, password: 'a'.repeat(129) }).success).toBe(false);

    const loginBase = { email: 'maria@example.com', password: 'x' };
    expect(loginSchema.safeParse({ ...loginBase, password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ ...loginBase, password: 'a'.repeat(128) }).success).toBe(true);
    expect(loginSchema.safeParse({ ...loginBase, password: 'a'.repeat(129) }).success).toBe(false);
  });

  test('AUTH-SCHEMA-005: birthday aceita YYYY-MM-DD e rejeita formatos inválidos', () => {
    expect(registerSchema.safeParse({ ...validRegister, birthday: '1995-08-20' }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, birthday: '20/08/1995' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, birthday: '1995-8-20' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, birthday: 'data' }).success).toBe(false);
  });

  test('AUTH-SCHEMA-006: opcionais gender/phone/cpf aceitam string/null, respeitam 30/20/14 e rejeitam tipos inválidos', () => {
    expect(registerSchema.safeParse({ ...validRegister, gender: null }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, gender: 'F' }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, gender: 'g'.repeat(30) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, gender: 'g'.repeat(31) }).success).toBe(false);

    expect(registerSchema.safeParse({ ...validRegister, phone: '1'.repeat(20) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, phone: '1'.repeat(21) }).success).toBe(false);

    expect(registerSchema.safeParse({ ...validRegister, cpf: '1'.repeat(14) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, cpf: '1'.repeat(15) }).success).toBe(false);

    expect(registerSchema.safeParse({ ...validRegister, gender: 123 }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, phone: {} }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, cpf: 123 }).success).toBe(false);
  });

  test('AUTH-SCHEMA-007: role e chaves desconhecidas são removidos pelo Zod', () => {
    const result = registerSchema.safeParse({
      ...validRegister,
      role: 'ADMIN',
      isAdmin: true,
      extra: 'x',
    });

    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty('role');
    expect(result.data).not.toHaveProperty('isAdmin');
    expect(result.data).not.toHaveProperty('extra');
  });

  test('AUTH-SCHEMA-008: login normaliza email e rejeita obrigatórios ausentes', () => {
    const ok = loginSchema.safeParse({
      email: ' MARIA@EXAMPLE.COM ',
      password: 'x',
    });

    expect(ok.success).toBe(true);
    expect(ok.data.email).toBe('maria@example.com');

    expect(loginSchema.safeParse({}).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'maria@example.com' }).success).toBe(false);
  });

  test('AUTH-SCHEMA-009: opcionais ausentes e null são aceitos no registro', () => {
    const omitted = registerSchema.safeParse(validRegister);
    const withNulls = registerSchema.safeParse({
      ...validRegister,
      gender: null,
      birthday: null,
      phone: null,
      cpf: null,
    });

    expect(omitted.success).toBe(true);
    expect(withNulls.success).toBe(true);
    expect(withNulls.data.birthday).toBeNull();
  });
});
