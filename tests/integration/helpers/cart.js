import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../../../src/app.js';
import { ACCESS_COOKIE, ORIGIN, seedSession } from './auth.js';
import { prisma } from './prisma.js';

export { ORIGIN, prisma };

export function uniqueSuffix() {
  return randomUUID().slice(0, 8);
}

export async function createProductFixture({
  name = 'Aliança Prata Lisa',
  slug,
  sku = null,
  description = 'Aliança em prata com acabamento polido.',
  price = 299.9,
  material = 'PRATA',
  occasion = ['CASAMENTO', 'NOIVADO'],
  size = 18,
  stock = 10,
  engravingAvailable = false,
  active = true,
  pair = false,
  media = [],
} = {}) {
  return prisma.product.create({
    data: {
      name,
      slug: slug ?? `alianca-${uniqueSuffix()}`,
      sku,
      description,
      price,
      material,
      occasion,
      pair,
      engravingAvailable,
      active,
      sizes: {
        create: [{ type: 'UNICO', size, stock }],
      },
      media: media.length
        ? {
            create: media.map(({ position, imageUrl }) => ({
              position,
              imageUrl:
                imageUrl ?? `https://storage.example.com/products/${uniqueSuffix()}-${position}.jpg`,
            })),
          }
        : undefined,
    },
  });
}

export async function createUserSession(overrides = {}) {
  const { user, access } = await seedSession(overrides);

  return { user, accessToken: access.value };
}

function sessionRequest(method, path, accessToken, { headers, origin } = {}) {
  let req = request(app)[method](path);

  if (origin !== null) req = req.set('Origin', origin ?? ORIGIN);
  if (accessToken) req = req.set('Cookie', `${ACCESS_COOKIE}=${accessToken}`);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return req;
}

export function cartGet(accessToken, { headers } = {}) {
  let req = request(app).get('/cart');

  if (accessToken) req = req.set('Cookie', `${ACCESS_COOKIE}=${accessToken}`);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }

  return req;
}

export function cartAddItem(accessToken, body, options = {}) {
  const req = sessionRequest('post', '/cart/items', accessToken, options);
  return body === undefined ? req : req.send(body);
}

export function cartPatchItem(accessToken, productId, body, options = {}) {
  const path = `/cart/items/${encodeURIComponent(productId)}`;
  const req = sessionRequest('patch', path, accessToken, options);
  return body === undefined ? req : req.send(body);
}

export function cartRemoveItem(accessToken, productId, options = {}) {
  const path = `/cart/items/${encodeURIComponent(productId)}`;
  return sessionRequest('delete', path, accessToken, options);
}

export function cartClear(accessToken, options = {}) {
  return sessionRequest('delete', '/cart', accessToken, options);
}
