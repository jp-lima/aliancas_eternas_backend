import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, vi } from 'vitest';
import { app } from '../../src/app.js';
import { ACCESS_COOKIE, ORIGIN } from './helpers/auth.js';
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

function ordersGet(accessToken, path = '/orders') {
  let req = request(app).get(path);
  if (accessToken) req = req.set('Cookie', `${ACCESS_COOKIE}=${accessToken}`);
  return req;
}

async function createOrderFor(session, overrides = {}) {
  const product = overrides.product ?? (await createProductFixture({ price: 100, stock: 10 }));
  return createOrderFixture({
    userId: session.user.id,
    items: [
      {
        productId: product.id,
        productName: product.name,
        unitPrice: 100,
        quantity: 2,
        sizes: [
          {
            productSizeId: product.sizes[0].id,
            type: product.sizes[0].type,
            size: product.sizes[0].size,
          },
        ],
      },
    ],
    ...overrides,
    product: undefined,
  });
}

describe('GET /orders e GET /orders/:id', () => {
  test('ORDERS-LIST-001: sem autenticação retorna 401', async () => {
    const res = await ordersGet();

    expect(res.status).toBe(401);
  });

  test('ORDERS-LIST-002: usuário sem pedidos recebe lista vazia com meta', async () => {
    const { accessToken } = await createUserSession();

    const res = await ordersGet(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
  });

  test('ORDERS-LIST-003: lista somente pedidos do próprio usuário em createdAt desc com shape público', async () => {
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const product = await createProductFixture({ price: 100, stock: 10 });

    const older = await createOrderFor(userA, {
      product,
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    const newer = await createOrderFor(userA, {
      product,
      createdAt: new Date('2026-12-22T10:00:00.000Z'),
      status: 'PAGO',
    });
    const other = await createOrderFor(userB, {
      product,
      createdAt: new Date('2026-12-21T10:00:00.000Z'),
    });

    const res = await ordersGet(userA.accessToken);

    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.id)).toEqual([newer.id, older.id]);
    expect(res.body.data.map((order) => order.id)).not.toContain(other.id);
    expect(res.body.data[0]).toMatchObject({
      status: 'PAGO',
      totalPrice: '200.00',
      shippingPrice: '0.00',
    });
    expect(res.body.data[0]).not.toHaveProperty('user');
    expect(res.body.data[0].items).toHaveLength(1);
    expect(res.body.data[0].items[0]).toMatchObject({
      productId: product.id,
      productName: product.name,
      unitPrice: '100.00',
      quantity: 2,
      sizes: [{ type: 'UNICO', size: '18.00' }],
    });
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
  });

  test('ORDERS-LIST-004: paginação com page/limit e meta', async () => {
    const session = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });

    const orders = [];
    for (let i = 0; i < 3; i += 1) {
      orders.push(
        await createOrderFor(session, {
          product,
          createdAt: new Date(`2026-12-2${i}T10:00:00.000Z`),
        }),
      );
    }

    const page1 = await ordersGet(session.accessToken).query({ page: '1', limit: '2' });
    const page2 = await ordersGet(session.accessToken).query({ page: '2', limit: '2' });

    expect(page1.status).toBe(200);
    expect(page1.body.data.map((order) => order.id)).toEqual([orders[2].id, orders[1].id]);
    expect(page1.body.meta).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });

    expect(page2.status).toBe(200);
    expect(page2.body.data.map((order) => order.id)).toEqual([orders[0].id]);
    expect(page2.body.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  test('ORDERS-LIST-005: filtro por status e validação de query', async () => {
    const session = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const pedido = await createOrderFor(session, { product, status: 'PEDIDO' });
    const pago = await createOrderFor(session, { product, status: 'PAGO' });

    const filtered = await ordersGet(session.accessToken).query({ status: 'PAGO' });
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.map((order) => order.id)).toEqual([pago.id]);

    const invalidStatus = await ordersGet(session.accessToken).query({ status: 'INVALIDO' });
    expect(invalidStatus.status).toBe(400);

    const invalidLimit = await ordersGet(session.accessToken).query({ limit: '101' });
    expect(invalidLimit.status).toBe(400);

    expect(pedido.id).toBeDefined();
  });

  test('ORDERS-GET-001: retorna pedido do próprio usuário', async () => {
    const session = await createUserSession();
    const product = await createProductFixture({ price: 100, stock: 10 });
    const order = await createOrderFor(session, { product });

    const res = await ordersGet(session.accessToken, `/orders/${order.id}`);

    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({
      id: order.id,
      status: 'PEDIDO',
      totalPrice: '200.00',
      shippingPrice: '0.00',
      paymentMethod: 'MERCADO_PAGO',
      paidAt: null,
    });
    expect(res.body.order).not.toHaveProperty('user');
    expect(res.body.order.items).toHaveLength(1);
    expect(res.body.order.items[0].sizes).toEqual([
      { type: 'UNICO', size: '18.00' },
    ]);
  });

  test('ORDERS-GET-002: UUID inválido retorna 400', async () => {
    const { accessToken } = await createUserSession();

    const res = await ordersGet(accessToken, '/orders/nao-uuid');

    expect(res.status).toBe(400);
  });

  test('ORDERS-GET-003: pedido existente é acessível e inexistente retorna 404', async () => {
    const session = await createUserSession();
    const product = await createProductFixture({ price: 100, stock: 10 });
    const existing = await createOrderFor(session, { product });

    expect((await ordersGet(session.accessToken, `/orders/${existing.id}`)).status).toBe(200);

    const res = await ordersGet(session.accessToken, `/orders/${randomUUID()}`);

    expect(res.status).toBe(404);
  });

  test('ORDERS-GET-004: pedido próprio é acessível, mas pedido de outro usuário retorna 404 sem vazar dados', async () => {
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const product = await createProductFixture({ price: 100, stock: 10 });
    const orderA = await createOrderFor(userA, { product });

    expect((await ordersGet(userA.accessToken, `/orders/${orderA.id}`)).status).toBe(200);

    const res = await ordersGet(userB.accessToken, `/orders/${orderA.id}`);

    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain(orderA.id);
  });

  test('ORDERS-GET-005: sem autenticação retorna 401', async () => {
    const res = await ordersGet(undefined, `/orders/${randomUUID()}`);

    expect(res.status).toBe(401);
  });

  test('ORDERS-SEC-001: cliente não possui rota de atualização/exclusão de pedido', async () => {
    const session = await createUserSession();
    const product = await createProductFixture({ price: 100, stock: 10 });
    const order = await createOrderFor(session, { product });

    expect((await ordersGet(session.accessToken, `/orders/${order.id}`)).status).toBe(200);

    const patchRes = await request(app)
      .patch(`/orders/${order.id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', `${ACCESS_COOKIE}=${session.accessToken}`)
      .send({ status: 'CANCELADO' });

    const deleteRes = await request(app)
      .delete(`/orders/${order.id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', `${ACCESS_COOKIE}=${session.accessToken}`);

    expect(patchRes.status).toBe(404);
    expect(deleteRes.status).toBe(404);

    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
  });
});
