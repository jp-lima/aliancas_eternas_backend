import { randomUUID } from 'node:crypto';
import { beforeEach, vi } from 'vitest';
import {
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';
import { createOrderFixture, mercadoPagoWebhookRequest } from './helpers/checkout.js';
import { mercadoPagoMock, resetMercadoPagoMock } from './helpers/mercado-pago-fake.js';

vi.mock('../../src/modules/orders/mercado-pago.service.js', async () => {
  const fake = await import('./helpers/mercado-pago-fake.js');
  return fake;
});

beforeEach(() => {
  resetMercadoPagoMock();
});

async function seedOrder({
  status = 'PEDIDO',
  productStock = 10,
  quantity = 2,
  paidAt = null,
} = {}) {
  const session = await createUserSession();
  const product = await createProductFixture({ price: 100, stock: productStock });
  const order = await createOrderFixture({
    userId: session.user.id,
    status,
    paidAt,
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

  return { session, product, order };
}

async function sizeStock(product) {
  return prisma.productSize
    .findUnique({ where: { id: product.sizes[0].id } })
    .then((size) => size.stock);
}

function paymentFor(order, overrides = {}) {
  return {
    id: 'mp-pay-1',
    status: 'approved',
    external_reference: order.id,
    payment_method_id: 'pix',
    date_approved: '2026-12-27T15:00:00.000Z',
    ...overrides,
  };
}

async function sendWebhook(paymentId, {
  validate = true,
  body,
  query,
  headers = {
    'x-signature': 'ts=1700000000,v1=assinatura-de-teste',
    'x-request-id': 'req-123',
  },
} = {}) {
  mercadoPagoMock.validateWebhookSignature.mockReturnValue(validate);

  return mercadoPagoWebhookRequest({
    paymentId,
    query,
    body: body ?? {
      action: 'payment.updated',
      type: 'payment',
      data: { id: paymentId },
    },
    headers,
  });
}

describe('POST /webhooks/mercado-pago', () => {
  test('WEBHOOK-SIG-001: assinatura inválida retorna 401 e não processa pagamento', async () => {
    const { product, order } = await seedOrder();
    const paymentId = 'mp-pay-sig';

    const res = await sendWebhook(paymentId, { validate: false });

    expect(res.status).toBe(401);
    expect(mercadoPagoMock.validateWebhookSignature).toHaveBeenCalledTimes(1);
    expect(mercadoPagoMock.getPayment).not.toHaveBeenCalled();
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-IPN-001: IPN legado de payment é ignorado com 200 sem validar assinatura', async () => {
    const { product, order } = await seedOrder();
    mercadoPagoMock.validateWebhookSignature.mockReturnValue(false);

    const res = await mercadoPagoWebhookRequest({
      query: { id: 'mp-pay-ipn', topic: 'payment' },
      body: { resource: 'mp-pay-ipn', topic: 'payment' },
      headers: {
        'x-signature': 'ts=1700000000,v1=assinatura-ipn',
        'x-request-id': 'req-ipn',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
    expect(mercadoPagoMock.validateWebhookSignature).not.toHaveBeenCalled();
    expect(mercadoPagoMock.getPayment).not.toHaveBeenCalled();
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-IPN-002: IPN legado de merchant_order é ignorado com 200 sem validar assinatura', async () => {
    const { order } = await seedOrder();
    mercadoPagoMock.validateWebhookSignature.mockReturnValue(false);

    const res = await mercadoPagoWebhookRequest({
      query: { id: 'mp-order-ipn', topic: 'merchant_order' },
      body: {
        resource: 'https://api.mercadolibre.com/merchant_orders/mp-order-ipn',
        topic: 'merchant_order',
      },
      headers: {
        'x-signature': 'ts=1700000000,v1=assinatura-ipn',
        'x-request-id': 'req-ipn',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
    expect(mercadoPagoMock.validateWebhookSignature).not.toHaveBeenCalled();
    expect(mercadoPagoMock.getPayment).not.toHaveBeenCalled();
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
  });

  test('WEBHOOK-IGNORE-001: tipo diferente de payment retorna 200 sem efeito', async () => {
    const { order } = await seedOrder();

    const res = await sendWebhook('merchant-1', {
      query: { type: 'merchant_order' },
      body: { action: 'merchant_order.updated', type: 'merchant_order', data: { id: 'merchant-1' } },
    });

    expect(res.status).toBe(200);
    expect(mercadoPagoMock.getPayment).not.toHaveBeenCalled();
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
  });

  test('WEBHOOK-TRUST-001: status no body é ignorado; vale o pagamento consultado na API', async () => {
    const { order } = await seedOrder();
    const paymentId = 'mp-pay-trust';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'pending', payment_method_id: null }),
    );

    const res = await sendWebhook(paymentId, {
      body: {
        action: 'payment.updated',
        type: 'payment',
        status: 'approved',
        data: { id: paymentId },
      },
    });

    expect(res.status).toBe(200);
    expect(mercadoPagoMock.getPayment).toHaveBeenCalledTimes(1);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(stored.mercadoPagoPaymentId).toBe(paymentId);
  });

  test('WEBHOOK-PENDING-001: pending/in_process/authorized/in_mediation não alteram status', async () => {
    const { product, order } = await seedOrder();
    const statuses = ['pending', 'in_process', 'authorized', 'in_mediation'];

    for (const [index, status] of statuses.entries()) {
      const paymentId = `mp-pay-pending-${index}`;
      mercadoPagoMock.getPayment.mockResolvedValue(
        paymentFor(order, { id: paymentId, status }),
      );

      const res = await sendWebhook(paymentId);
      expect(res.status).toBe(200);
    }

    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(stored.paidAt).toBeNull();
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-REJECTED-001: rejected mantém pedido em PEDIDO e estoque reservado', async () => {
    const { product, order } = await seedOrder();
    const paymentId = 'mp-pay-rejected';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'rejected' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(stored.paidAt).toBeNull();
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-PAY-001: approved de PEDIDO vira PAGO com paidAt/paymentMethod/paymentId', async () => {
    const { product, order } = await seedOrder({ status: 'PEDIDO', quantity: 2 });
    const paymentId = 'mp-pay-approved';
    const approvedAt = '2026-12-27T15:00:00.000Z';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, date_approved: approvedAt }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PAGO');
    expect(stored.paidAt.toISOString()).toBe(approvedAt);
    expect(stored.paymentMethod).toBe('pix');
    expect(stored.mercadoPagoPaymentId).toBe(paymentId);
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-PAY-002: approved de N_PAGO reserva estoque novamente', async () => {
    const { product, order } = await seedOrder({
      status: 'N_PAGO',
      productStock: 10,
      quantity: 3,
    });
    const paymentId = 'mp-pay-from-npago';
    mercadoPagoMock.getPayment.mockResolvedValue(paymentFor(order, { id: paymentId }));

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PAGO');
    expect(await sizeStock(product)).toBe(7);
  });

  test('WEBHOOK-PAY-003: approved quando já PAGO é idempotente e preserva paidAt', async () => {
    const existingPaidAt = new Date('2026-12-26T10:00:00.000Z');
    const { product, order } = await seedOrder({
      status: 'PAGO',
      paidAt: existingPaidAt,
      quantity: 2,
    });
    const paymentId = 'mp-pay-idempotent';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, date_approved: '2026-12-27T15:00:00.000Z' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PAGO');
    expect(stored.paidAt.toISOString()).toBe(existingPaidAt.toISOString());
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-CANCEL-001: cancelled de PEDIDO vira CANCELADO e devolve estoque', async () => {
    const { product, order } = await seedOrder({ status: 'PEDIDO', quantity: 2 });
    const paymentId = 'mp-pay-cancelled';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'cancelled' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('CANCELADO');
    expect(await sizeStock(product)).toBe(12);
  });

  test('WEBHOOK-CANCEL-002: cancelled quando já CANCELADO não devolve estoque novamente', async () => {
    const { product, order } = await seedOrder({
      status: 'CANCELADO',
      productStock: 10,
      quantity: 2,
    });
    const paymentId = 'mp-pay-cancelled-idempotent';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'cancelled' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('CANCELADO');
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-REFUND-001: refunded de PAGO vira REEMBOLSADO e devolve estoque', async () => {
    const { product, order } = await seedOrder({
      status: 'PAGO',
      paidAt: new Date(),
      quantity: 2,
    });
    const paymentId = 'mp-pay-refunded';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'refunded' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('REEMBOLSADO');
    expect(await sizeStock(product)).toBe(12);
  });

  test('WEBHOOK-REFUND-002: charged_back de ENTREGUE vira REEMBOLSADO e devolve estoque', async () => {
    const { product, order } = await seedOrder({
      status: 'ENTREGUE',
      paidAt: new Date(),
      quantity: 2,
    });
    const paymentId = 'mp-pay-charged-back';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'charged_back' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('REEMBOLSADO');
    expect(await sizeStock(product)).toBe(12);
  });

  test('WEBHOOK-REFUND-003: refunded quando já REEMBOLSADO não devolve estoque novamente', async () => {
    const { product, order } = await seedOrder({
      status: 'REEMBOLSADO',
      paidAt: new Date(),
      quantity: 2,
    });
    const paymentId = 'mp-pay-refunded-idempotent';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, status: 'refunded' }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('REEMBOLSADO');
    expect(await sizeStock(product)).toBe(10);
  });

  test('WEBHOOK-NOTFOUND-001: payment com external_reference desconhecido retorna 200 sem efeito', async () => {
    const { order } = await seedOrder();
    const paymentId = 'mp-pay-unknown-order';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, {
        id: paymentId,
        external_reference: randomUUID(),
      }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
  });

  test('WEBHOOK-NOREF-001: payment sem external_reference retorna 200 sem efeito', async () => {
    const { order } = await seedOrder();
    const paymentId = 'mp-pay-no-ref';
    mercadoPagoMock.getPayment.mockResolvedValue(
      paymentFor(order, { id: paymentId, external_reference: undefined }),
    );

    const res = await sendWebhook(paymentId);

    expect(res.status).toBe(200);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
  });

  test('WEBHOOK-ERROR-001: erro ao consultar pagamento retorna 500 para o MP tentar de novo', async () => {
    const { product, order } = await seedOrder();
    mercadoPagoMock.getPayment.mockRejectedValue(new Error('MP timeout'));

    const res = await sendWebhook('mp-pay-error');

    expect(res.status).toBe(500);
    const stored = await prisma.order.findUnique({ where: { id: order.id } });
    expect(stored.status).toBe('PEDIDO');
    expect(await sizeStock(product)).toBe(10);
  });
});
