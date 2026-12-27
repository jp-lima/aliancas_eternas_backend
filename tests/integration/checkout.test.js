import { randomUUID } from 'node:crypto';
import { beforeEach, vi } from 'vitest';
import {
  cartAddItem,
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';
import {
  adminOrderRequest,
  adminOrdersRequest,
  checkoutBody,
  checkoutRequest,
  mercadoPagoWebhookRequest,
} from './helpers/checkout.js';
import {
  mercadoPagoMock,
  resetMercadoPagoMock,
} from './helpers/mercado-pago-fake.js';

vi.mock('../../src/modules/orders/mercado-pago.service.js', async () => {
  const fake = await import('./helpers/mercado-pago-fake.js');
  return fake;
});

beforeEach(() => {
  resetMercadoPagoMock();
});

async function createCartWithProduct({
  productOverrides = {},
  quantity = 1,
  productUpdates,
} = {}) {
  const { user, accessToken } = await createUserSession();
  const product = await createProductFixture({
    price: 100,
    stock: 10,
    ...productOverrides,
  });

  const addRes = await cartAddItem(accessToken, {
    productId: product.id,
    quantity,
  });
  expect(addRes.status).toBe(200);

  if (productUpdates) {
    await prisma.product.update({
      where: { id: product.id },
      data: productUpdates,
    });
  }

  return { user, accessToken, product };
}

describe('Checkout — regras de estoque, produto e autorização', () => {
  test('CHECKOUT-STOCK-001: produto com estoque 0 retorna 409 sem criar pedido', async () => {
    const { user, accessToken, product } = await createCartWithProduct({
      quantity: 1,
      productUpdates: { stock: 0 },
    });

    const res = await checkoutRequest(accessToken, checkoutBody([product.id]));

    expect(res.status).toBe(409);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);

    const productAfter = await prisma.product.findUnique({ where: { id: product.id } });
    expect(productAfter.stock).toBe(0);

    const cart = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    expect(cart).not.toBeNull();
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ productId: product.id, quantity: 1 });
  });

  test('CHECKOUT-STOCK-002: quantidade 3 com estoque 2 retorna 409 sem criar pedido', async () => {
    const { user, accessToken, product } = await createCartWithProduct({
      quantity: 3,
      productUpdates: { stock: 2 },
    });

    const res = await checkoutRequest(accessToken, checkoutBody([product.id]));

    expect(res.status).toBe(409);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);

    const productAfter = await prisma.product.findUnique({ where: { id: product.id } });
    expect(productAfter.stock).toBe(2);

    const cart = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    expect(cart).not.toBeNull();
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ productId: product.id, quantity: 3 });
  });

  test('CHECKOUT-PRODUCT-001: produto inativo retorna 409 sem criar pedido', async () => {
    const { user, accessToken, product } = await createCartWithProduct({
      quantity: 1,
      productUpdates: { active: false },
    });

    const res = await checkoutRequest(accessToken, checkoutBody([product.id]));

    expect(res.status).toBe(409);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);

    const productAfter = await prisma.product.findUnique({ where: { id: product.id } });
    expect(productAfter.active).toBe(false);
    expect(productAfter.stock).toBe(10);

    const cart = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    expect(cart).not.toBeNull();
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ productId: product.id, quantity: 1 });
  });

  test('CHECKOUT-ADMIN-001: usuário sem role ADMIN não acessa endpoints admin de vendas', async () => {
    const { accessToken } = await createUserSession();

    const listRes = await adminOrdersRequest(accessToken);
    expect(listRes.status).toBe(403);

    const detailRes = await adminOrderRequest(accessToken, randomUUID());
    expect(detailRes.status).toBe(403);
  });

  test('CHECKOUT-ADMIN-002: requisição sem autenticação ao endpoint admin retorna 401', async () => {
    const res = await adminOrdersRequest(undefined);

    expect(res.status).toBe(401);
  });

  test('CHECKOUT-ADMIN-003: admin acessa a listagem de vendas vazia', async () => {
    const { accessToken } = await createUserSession({
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    const res = await adminOrdersRequest(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
  });

  test('CHECKOUT-FLOW-001: smoke de compra → webhook approved → carrinho apagado', async () => {
    const { user, accessToken } = await createUserSession();
    const product = await createProductFixture({
      name: 'Anel de Compromisso',
      price: 100,
      stock: 5,
    });

    const addRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 2,
    });
    expect(addRes.status).toBe(200);

    mercadoPagoMock.createPreference.mockResolvedValue({
      preferenceId: 'pref-123',
      initPoint: 'https://mp.example/checkout/pref-123',
    });

    const body = checkoutBody([product.id], {
      items: [
        {
          productId: product.id,
          materialChoice: 'PRATA_925',
          engraving: true,
          engravingMale: 'João',
          engravingFemale: 'Maria',
        },
      ],
    });

    const checkoutRes = await checkoutRequest(accessToken, body);

    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.initPoint).toBe('https://mp.example/checkout/pref-123');

    const { order } = checkoutRes.body;
    expect(order.id).toEqual(expect.any(String));
    expect(order).toMatchObject({
      status: 'PEDIDO',
      totalPrice: '220.00',
      shippingPrice: '20.00',
      paymentMethod: 'MERCADO_PAGO',
      paidAt: null,
      address: body.address,
      city: body.city,
      state: body.state,
      zipCode: body.zipCode,
      complement: body.complement,
    });
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({
      productId: product.id,
      productName: 'Anel de Compromisso',
      unitPrice: '100.00',
      quantity: 2,
      materialChoice: 'PRATA_925',
      engraving: true,
      engravingMale: 'João',
      engravingFemale: 'Maria',
    });

    expect(mercadoPagoMock.createPreference).toHaveBeenCalledTimes(1);

    const storedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(storedOrder).not.toBeNull();
    expect(storedOrder.status).toBe('PEDIDO');
    expect(storedOrder.paymentMethod).toBe('MERCADO_PAGO');
    expect(storedOrder.totalPrice.toFixed(2)).toBe('220.00');
    expect(storedOrder.shippingPrice.toFixed(2)).toBe('20.00');
    expect(storedOrder.mercadoPagoPreferenceId).toBe('pref-123');

    const productAfterCheckout = await prisma.product.findUnique({
      where: { id: product.id },
    });
    expect(productAfterCheckout.stock).toBe(3);

    expect(await prisma.cart.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.cartItem.count()).toBe(0);

    const paymentId = 'mp-payment-123';
    const approvedAt = '2026-12-27T15:00:00.000Z';
    mercadoPagoMock.getPayment.mockResolvedValue({
      id: paymentId,
      status: 'approved',
      external_reference: order.id,
      payment_method_id: 'pix',
      date_approved: approvedAt,
    });

    const webhookRes = await mercadoPagoWebhookRequest({
      paymentId,
      body: {
        action: 'payment.updated',
        type: 'payment',
        data: { id: paymentId },
      },
      headers: {
        'x-signature': 'ts=1700000000,v1=assinatura-de-teste',
        'x-request-id': 'req-123',
      },
    });

    expect(webhookRes.status).toBe(200);
    expect(mercadoPagoMock.validateWebhookSignature).toHaveBeenCalledTimes(1);
    expect(mercadoPagoMock.getPayment).toHaveBeenCalledTimes(1);

    const orderAfterWebhook = await prisma.order.findUnique({ where: { id: order.id } });
    expect(orderAfterWebhook.status).toBe('PAGO');
    expect(orderAfterWebhook.paidAt).not.toBeNull();
    expect(orderAfterWebhook.paidAt.toISOString()).toBe(approvedAt);
    expect(orderAfterWebhook.paymentMethod).toBe('pix');
    expect(orderAfterWebhook.mercadoPagoPaymentId).toBe(paymentId);

    const productAfterWebhook = await prisma.product.findUnique({
      where: { id: product.id },
    });
    expect(productAfterWebhook.stock).toBe(3);
    expect(await prisma.cart.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.cartItem.count()).toBe(0);
  });
});
