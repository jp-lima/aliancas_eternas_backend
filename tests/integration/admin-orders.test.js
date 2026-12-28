import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, vi } from 'vitest';
import { app } from '../../src/app.js';
import { ACCESS_COOKIE, ORIGIN } from './helpers/auth.js';
import { createProductFixture, createUserSession, prisma } from './helpers/cart.js';
import {
  adminOrderRequest,
  adminOrderStatusRequest,
  adminOrdersRequest,
  createOrderFixture,
} from './helpers/checkout.js';
import { resetMercadoPagoMock } from './helpers/mercado-pago-fake.js';

vi.mock('../../src/modules/orders/mercado-pago.service.js', async () => {
  const fake = await import('./helpers/mercado-pago-fake.js');
  return fake;
});

beforeEach(() => {
  resetMercadoPagoMock();
});

async function createAdminSession() {
  return createUserSession({ email: 'admin@example.com', role: 'ADMIN', name: 'Admin' });
}

async function createOrderFor(session, { product, items, ...overrides } = {}) {
  const resolvedProduct =
    product ?? (await createProductFixture({ price: 100, stock: 10 }));
  const rawItems = items ?? [
    {
      productId: resolvedProduct.id,
      productName: resolvedProduct.name,
      unitPrice: 100,
      quantity: 2,
    },
  ];
  const resolvedItems = await Promise.all(
    rawItems.map(async (item) => {
      if (item.sizes) return item;

      const productSize = resolvedProduct.id === item.productId
        ? resolvedProduct.sizes[0]
        : await prisma.productSize.findFirst({
            where: { productId: item.productId },
            orderBy: { size: 'asc' },
          });

      return {
        ...item,
        sizes: productSize
          ? [
              {
                productSizeId: productSize.id,
                type: productSize.type,
                size: productSize.size,
              },
            ]
          : undefined,
      };
    }),
  );

  return createOrderFixture({
    userId: session.user.id,
    items: resolvedItems,
    ...overrides,
  });
}

async function sizeStock(product) {
  return prisma.productSize
    .findUnique({ where: { id: product.sizes[0].id } })
    .then((size) => size.stock);
}

describe('Admin orders', () => {
  test('ADMIN-ORDER-LIST-001: lista pedidos de todos os usuários em createdAt desc com user', async () => {
    const admin = await createAdminSession();
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const product = await createProductFixture({ price: 100, stock: 10 });

    const first = await createOrderFor(userA, {
      product,
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    const second = await createOrderFor(userB, {
      product,
      createdAt: new Date('2026-12-22T10:00:00.000Z'),
      status: 'PAGO',
    });

    const res = await adminOrdersRequest(admin.accessToken);

    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.id)).toEqual([second.id, first.id]);
    expect(res.body.data[0]).toMatchObject({
      status: 'PAGO',
      totalPrice: '200.00',
      shippingPrice: '0.00',
      items: [{ sizes: [{ type: 'UNICO', size: '18.00' }] }],
    });
    expect(res.body.data[0].user).toEqual({
      id: userB.user.id,
      name: userB.user.name,
      email: userB.user.email,
    });
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
  });

  test('ADMIN-ORDER-LIST-002: filtra por status', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const pedido = await createOrderFor(user, { product, status: 'PEDIDO' });
    const pago = await createOrderFor(user, { product, status: 'PAGO' });

    const res = await adminOrdersRequest(admin.accessToken, { query: { status: 'PAGO' } });

    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.id)).toEqual([pago.id]);
    expect(pedido.id).toBeDefined();
  });

  test('ADMIN-ORDER-LIST-003: filtra por userId', async () => {
    const admin = await createAdminSession();
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const product = await createProductFixture({ price: 10, stock: 10 });
    const fromA = await createOrderFor(userA, { product });
    const fromB = await createOrderFor(userB, { product });

    const res = await adminOrdersRequest(admin.accessToken, {
      query: { userId: userA.user.id },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.id)).toEqual([fromA.id]);
    expect(res.body.data.map((order) => order.id)).not.toContain(fromB.id);
  });

  test('ADMIN-ORDER-LIST-004: filtra por intervalo createdFrom/createdTo', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    await createOrderFor(user, {
      product,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    });
    const middle = await createOrderFor(user, {
      product,
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    await createOrderFor(user, {
      product,
      createdAt: new Date('2026-12-30T10:00:00.000Z'),
    });

    const res = await adminOrdersRequest(admin.accessToken, {
      query: {
        createdFrom: '2026-12-15',
        createdTo: '2026-12-25',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.id)).toEqual([middle.id]);
  });

  test('ADMIN-ORDER-LIST-005: paginação com page/limit e meta', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });

    const orders = [];
    for (let i = 0; i < 3; i += 1) {
      orders.push(
        await createOrderFor(user, {
          product,
          createdAt: new Date(`2026-12-2${i}T10:00:00.000Z`),
        }),
      );
    }

    const res = await adminOrdersRequest(admin.accessToken, {
      query: { page: '1', limit: '2' },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.id)).toEqual([orders[2].id, orders[1].id]);
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
  });

  test('ADMIN-ORDER-LIST-006: query inválida retorna 400', async () => {
    const admin = await createAdminSession();

    const invalidQueries = [
      { status: 'INVALIDO' },
      { userId: 'nao-uuid' },
      { limit: '101' },
      { createdFrom: 'data-invalida' },
    ];

    for (const query of invalidQueries) {
      const res = await adminOrdersRequest(admin.accessToken, { query });
      expect(res.status).toBe(400);
    }
  });

  test('ADMIN-ORDER-GET-001: admin vê detalhe de pedido de qualquer usuário com user', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession({ email: 'cliente@example.com', name: 'Cliente' });
    const product = await createProductFixture({ price: 100, stock: 10 });
    const order = await createOrderFor(user, { product });

    const res = await adminOrderRequest(admin.accessToken, order.id);

    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({
      id: order.id,
      status: 'PEDIDO',
      totalPrice: '200.00',
      shippingPrice: '0.00',
    });
    expect(res.body.order.user).toEqual({
      id: user.user.id,
      name: 'Cliente',
      email: 'cliente@example.com',
    });
    expect(res.body.order.items).toHaveLength(1);
  });

  test('ADMIN-ORDER-GET-002: UUID inválido retorna 400', async () => {
    const admin = await createAdminSession();

    const res = await adminOrderRequest(admin.accessToken, 'nao-uuid');

    expect(res.status).toBe(400);
  });

  test('ADMIN-ORDER-GET-003: pedido existente é acessível e inexistente retorna 404', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const existing = await createOrderFor(user, { product });

    expect((await adminOrderRequest(admin.accessToken, existing.id)).status).toBe(200);

    const res = await adminOrderRequest(admin.accessToken, randomUUID());

    expect(res.status).toBe(404);
  });

  test('ADMIN-ORDER-STATUS-001: transição mesma classe (PEDIDO → PAGO) não altera estoque', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const order = await createOrderFor(user, { product, status: 'PEDIDO' });

    const res = await adminOrderStatusRequest(admin.accessToken, order.id, {
      status: 'PAGO',
    });

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('PAGO');
    expect(await sizeStock(product)).toBe(10);
  });

  test('ADMIN-ORDER-STATUS-002: reservado → devolvido (PEDIDO → CANCELADO) devolve estoque dos itens', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const firstProduct = await createProductFixture({ price: 10, stock: 5 });
    const secondProduct = await createProductFixture({ price: 20, stock: 4 });
    const order = await createOrderFor(user, {
      status: 'PEDIDO',
      items: [
        {
          productId: firstProduct.id,
          productName: firstProduct.name,
          unitPrice: 10,
          quantity: 2,
        },
        {
          productId: secondProduct.id,
          productName: secondProduct.name,
          unitPrice: 20,
          quantity: 1,
        },
      ],
    });

    const res = await adminOrderStatusRequest(admin.accessToken, order.id, {
      status: 'CANCELADO',
    });

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('CANCELADO');
    expect(await sizeStock(firstProduct)).toBe(7);
    expect(await sizeStock(secondProduct)).toBe(5);
  });

  test('ADMIN-ORDER-STATUS-003: devolvido → reservado (N_PAGO → PEDIDO) debita estoque e permite negativo', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 1 });
    const order = await createOrderFor(user, {
      status: 'N_PAGO',
      items: [
        {
          productId: product.id,
          productName: product.name,
          unitPrice: 10,
          quantity: 3,
        },
      ],
    });

    const res = await adminOrderStatusRequest(admin.accessToken, order.id, {
      status: 'PEDIDO',
    });

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('PEDIDO');
    expect(await sizeStock(product)).toBe(-2);
  });

  test('ADMIN-ORDER-STATUS-004: transição para o mesmo status é no-op e 200', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });
    const order = await createOrderFor(user, { product, status: 'ENVIADO' });

    const res = await adminOrderStatusRequest(admin.accessToken, order.id, {
      status: 'ENVIADO',
    });

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('ENVIADO');
    expect(await sizeStock(product)).toBe(5);
  });

  test('ADMIN-ORDER-STATUS-005: status inválido, UUID inválido e pedido inexistente', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });
    const order = await createOrderFor(user, { product });

    const invalidStatus = await adminOrderStatusRequest(admin.accessToken, order.id, {
      status: 'INVALIDO',
    });
    const invalidId = await adminOrderStatusRequest(admin.accessToken, 'nao-uuid', {
      status: 'PAGO',
    });
    const notFound = await adminOrderStatusRequest(admin.accessToken, randomUUID(), {
      status: 'PAGO',
    });

    expect(invalidStatus.status).toBe(400);
    expect(invalidId.status).toBe(400);
    expect(notFound.status).toBe(404);
  });

  test('ADMIN-ORDER-STATUS-006: Content-Type não-JSON retorna 415 sem alterar pedido/estoque', async () => {
    const admin = await createAdminSession();
    const user = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });
    const order = await createOrderFor(user, { product, status: 'PEDIDO' });

    const res = await request(app)
      .patch(`/admin/orders/${order.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', `${ACCESS_COOKIE}=${admin.accessToken}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(res.status).toBe(415);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(await sizeStock(product)).toBe(5);
  });

  test('ADMIN-ORDER-STATUS-007: USER e anônimo não podem alterar status', async () => {
    const user = await createUserSession({ role: 'USER' });
    const product = await createProductFixture({ price: 10, stock: 5 });
    const order = await createOrderFor(user, { product });

    const userRes = await adminOrderStatusRequest(user.accessToken, order.id, {
      status: 'PAGO',
    });
    const anonymousRes = await adminOrderStatusRequest(undefined, order.id, {
      status: 'PAGO',
    });

    expect(userRes.status).toBe(403);
    expect(anonymousRes.status).toBe(401);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
  });
});
