export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  gender: true,
  birthday: true,
  phone: true,
  cpf: true,
  role: true,
  createdAt: true,
  updatedAt: true,
};

export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    gender: user.gender,
    birthday: user.birthday ? user.birthday.toISOString().slice(0, 10) : null,
    phone: user.phone,
    cpf: user.cpf,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
