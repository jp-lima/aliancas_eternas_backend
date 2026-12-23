import { publicUserSelect, toPublicUser } from '../../src/utils/public-user.js';

describe('public user', () => {
  test('AUTH-USER-001: remove passwordHashed e formata birthday como YYYY-MM-DD', () => {
    const user = {
      id: 'user-1',
      email: 'maria@example.com',
      name: 'Maria',
      gender: 'F',
      birthday: new Date('1995-08-20T00:00:00.000Z'),
      phone: '11999999999',
      cpf: null,
      role: 'USER',
      passwordHashed: '$argon2id$secret',
      createdAt: new Date('2026-12-23T12:00:00.000Z'),
      updatedAt: new Date('2026-12-23T12:00:00.000Z'),
    };

    const result = toPublicUser(user);

    expect(result).toEqual({
      id: 'user-1',
      email: 'maria@example.com',
      name: 'Maria',
      gender: 'F',
      birthday: '1995-08-20',
      phone: '11999999999',
      cpf: null,
      role: 'USER',
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
    expect(result).not.toHaveProperty('passwordHashed');
  });

  test('AUTH-USER-002: birthday nulo e publicUserSelect sem passwordHashed', () => {
    const result = toPublicUser({
      id: 'user-1',
      email: 'maria@example.com',
      name: 'Maria',
      gender: null,
      birthday: null,
      phone: null,
      cpf: null,
      role: 'USER',
      passwordHashed: '$argon2id$secret',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(result.birthday).toBeNull();
    expect(result).not.toHaveProperty('passwordHashed');
    expect(publicUserSelect).not.toHaveProperty('passwordHashed');
    expect(Object.keys(publicUserSelect).sort()).toEqual(
      [
        'id',
        'email',
        'name',
        'gender',
        'birthday',
        'phone',
        'cpf',
        'role',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
  });
});
