import '../support/env.js';
import { afterAll, beforeEach } from 'vitest';
import { authLimiter, refreshLimiter } from '../../src/middlewares/rate-limit.js';
import { prisma } from './helpers/prisma.js';

const TEST_IPS = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

beforeEach(async () => {
  for (const ip of TEST_IPS) {
    authLimiter.resetKey(ip);
    refreshLimiter.resetKey(ip);
  }

  await prisma.orderItemSize.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.cartItemSize.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.productMedia.deleteMany();
  await prisma.productSize.deleteMany();
  await prisma.product.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});
