import request from 'supertest';
import { app } from '../../../src/app.js';
import { ACCESS_COOKIE, ORIGIN } from './auth.js';
import { prisma } from './prisma.js';

export { ORIGIN, prisma };

export async function createOrderFixture({
  userId,
  status = 'PEDIDO',
  paymentMethod = 'MERCADO_PAGO',
  shippingPrice = 0,
  totalPrice,
  paidAt = null,
  mercadoPagoPreferenceId = null,
  mercadoPagoPaymentId = null,
  createdAt,
  address = 'Rua das Flores, 123',
  city = 'São Paulo',
  state = 'SP',
  zipCode = '01001-000',
  complement = null,
  items = [],
}) {
  const computedTotal =
    totalPrice ??
    items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0) +
      Number(shippingPrice);

  return prisma.order.create({
    data: {
      userId,
      status,
      paymentMethod,
      shippingPrice,
      totalPrice: computedTotal,
      paidAt,
      mercadoPagoPreferenceId,
      mercadoPagoPaymentId,
      address,
      city,
      state,
      zipCode,
      complement,
      ...(createdAt ? { createdAt } : {}),
      items: {
        create: items.map((item) => ({
          productId: item.productId,
          productName: item.productName ?? 'Produto',
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          materialChoice: item.materialChoice ?? null,
          engraving: item.engraving ?? false,
          engravingMale: item.engravingMale ?? null,
          engravingFemale: item.engravingFemale ?? null,
          ...(item.sizes?.length
            ? {
                sizes: {
                  create: item.sizes.map((size) => ({
                    productSizeId: size.productSizeId,
                    type: size.type,
                    size: size.size,
                  })),
                },
              }
            : {}),
        })),
      },
    },
    include: { items: { include: { sizes: true } } },
  });
}

export function checkoutBody(cartItemIds, overrides = {}) {
  const ids = Array.isArray(cartItemIds) ? cartItemIds : [cartItemIds];

  return {
    address: 'Rua das Flores, 123',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '01001-000',
    complement: 'Apto 1',
    items: ids.map((cartItemId) => ({
      cartItemId,
      materialChoice: 'PRATA_925',
      engraving: false,
    })),
    ...overrides,
  };
}

function setCommonHeaders(req, accessToken, { headers, origin = ORIGIN } = {}) {
  if (origin !== null) req = req.set('Origin', origin);
  if (accessToken) req = req.set('Cookie', `${ACCESS_COOKIE}=${accessToken}`);

  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return req;
}

export function checkoutRequest(accessToken, body, options = {}) {
  const req = setCommonHeaders(request(app).post('/checkout'), accessToken, options);
  return body === undefined ? req : req.send(body);
}

export function adminOrdersRequest(accessToken, { query, headers } = {}) {
  let req = setCommonHeaders(request(app).get('/admin/orders'), accessToken, { headers });
  if (query) req = req.query(query);
  return req;
}

export function adminOrderRequest(accessToken, orderId, { headers } = {}) {
  return setCommonHeaders(
    request(app).get(`/admin/orders/${encodeURIComponent(orderId)}`),
    accessToken,
    { headers },
  );
}

export function adminOrderStatusRequest(accessToken, orderId, body, options = {}) {
  const req = setCommonHeaders(
    request(app).patch(`/admin/orders/${encodeURIComponent(orderId)}/status`),
    accessToken,
    options,
  );
  return body === undefined ? req : req.send(body);
}

export function mercadoPagoWebhookRequest({ paymentId, body, headers, query = {} } = {}) {
  const defaultQuery = paymentId === undefined
    ? {}
    : { 'data.id': paymentId, type: 'payment' };

  let req = request(app).post('/webhooks/mercado-pago').query({
    ...defaultQuery,
    ...query,
  });

  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return body === undefined ? req : req.send(body);
}
