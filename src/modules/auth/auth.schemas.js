import { z } from '../../config/zod.js';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: z.string().min(8).max(128),
  gender: z.string().trim().max(30).nullish(),
  birthday: z.iso.date().nullish(),
  phone: z.string().trim().max(20).nullish(),
  cpf: z.string().trim().max(14).nullish(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
