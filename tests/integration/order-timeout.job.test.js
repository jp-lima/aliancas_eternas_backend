import { randomUUID } from 'node:crypto';
import { beforeEach, vi } from 'vitest';
import { createProductFixture, createUserSession, prisma } from './helpers/cart.js';
import { createOrderFixture } from './helpers/checkout.js';
import { resetMercadoPagoMock } from './helpers/mercado-pago-fake.js';

vi.mock('../../src/modules/orders/mercado-pago.service.js', async () => {
  const fake = await import('./helpers/mercado-pago-fake.js');
  return fake;
});

beforeEach(() => {
  resetMercadoPagoMock();
});

async function runJob() {
  const { runOrderTimeoutJob } = await import('../../src/jobs/order-timeout.job.js');
  return runOrderTimeoutJob();
}

async function seedOrder({
  status = 'PEDIDO',
  createdAt,
  productStock = 10,
  quantity = 2,
  email = `job-${randomUUID()}@example.com`,
} = {}) {
  const session = await createUserSession({ email });
  const product = await createProductFixture({ price: 100, stock: productStock });
  const order = await createOrderFixture({
    userId: session.user.id,
    status,
    createdAt: createdAt ?? new Date(Date.now() - 2 * 60 * 60 * 1000),
    items: [
      {
        productId: product.id,
        productName: product.name,
        unitPrice: 100,
        quantity,
        sizes: [
          {
            productSizeId: product.sizes[0].id,
            type: product.sizes[0].type,
            size: product.sizes[0].size,
          },
        ],
      },
    ],
  });

  return { order, product };
}

async function sizeStock(product) {
  return prisma.productSize
    .findUnique({ where: { id: product.sizes[0].id } })
    .then((size) => size.stock);
}

describe('Job de expiração de pedidos', () => {
  test('ORDER-JOB-001: pedido PEDIDO com mais de 1h vira N_PAGO e devolve estoque', async () => {
    const { order, product } = await seedOrder({
      status: 'PEDIDO',
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      quantity: 2,
    });

    await runJob();

    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('N_PAGO');
    expect(await sizeStock(product)).toBe(12);
  });

  test('ORDER-JOB-002: pedido PEDIDO recente (menos de 1h) não é alterado', async () => {
    const { order, product } = await seedOrder({
      status: 'PEDIDO',
      createdAt: new Date(Date.now() - 30 * 60 * 1000),
      quantity: 2,
    });

    await runJob();

    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(await sizeStock(product)).toBe(10);
  });

  test('ORDER-JOB-003: pedidos antigos que não estão em PEDIDO não são alterados', async () => {
    const oldDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const pagos = await seedOrder({ status: 'PAGO', createdAt: oldDate });
    const cancelados = await seedOrder({ status: 'CANCELADO', createdAt: oldDate });
    const reembolsados = await seedOrder({ status: 'REEMBOLSADO', createdAt: oldDate });

    await runJob();

    for (const { order, product } of [pagos, cancelados, reembolsados]) {
      const stored = await prisma.order.findUnique({ where: { id: order.id } });
      expect(stored.status).toBe(order.status);
      expect(await sizeStock(product)).toBe(10);
    }
  });

  test('ORDER-JOB-004: execução repetida do job é idempotente e não devolve estoque duas vezes', async () => {
    const { order, product } = await seedOrder({
      status: 'PEDIDO',
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      quantity: 2,
    });

    await runJob();
    await runJob();

    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('N_PAGO');
    expect(await sizeStock(product)).toBe(12);
  });
});
