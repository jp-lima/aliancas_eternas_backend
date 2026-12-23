import '../support/env.js';
import { afterAll, beforeEach } from 'vitest';
import { prisma } from './helpers/prisma.js';

beforeEach(async () => {
  await prisma.refreshToken.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});
