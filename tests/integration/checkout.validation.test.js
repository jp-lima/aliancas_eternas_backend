import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import { beforeEach, vi } from 'vitest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { ACCESS_COOKIE } from './helpers/auth.js';
import {
  ORIGIN,
  cartAddProduct,
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';
import { checkoutBody, checkoutRequest } from './helpers/checkout.js';
import { mercadoPagoMock, resetMercadoPagoMock } from './helpers/mercado-pago-fake.js';

vi.mock('../../src/modules/orders/mercado-pago.service.js', async () => {
  const fake = await import('./helpers/mercado-pago-fake.js');
  return fake;
});

beforeEach(() => {
  resetMercadoPagoMock();
});

async function seedCart({
  productOverrides = {},
  quantity = 1,
  productCount = 1,
} = {}) {
  const { user, accessToken } = await createUserSession();
  const products = [];
  const cartItems = [];

  for (let i = 0; i < productCount; i += 1) {
    products.push(
      await createProductFixture({
        price: 10,
        stock: 10,
        ...productOverrides,
      }),
    );
  }

  for (const product of products) {
    const res = await cartAddProduct(accessToken, product, quantity);
    expect(res.status).toBe(200);
    cartItems.push(res.body.cart.items.find((item) => item.productId === product.id));
  }

  return { user, accessToken, products, cartItems };
}

async function sizeStock(product) {
  return prisma.productSize
    .findUnique({ where: { id: product.sizes[0].id } })
    .then((size) => size.stock);
}

async function expiredToken() {
  const now = Math.floor(Date.now() / 1000);
  const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

  return new SignJWT({ role: 'USER' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject('user-1')
    .setIssuer('aliancas-eternas')
    .setAudience('aliancas-eternas-web')
    .setIssuedAt(now - 3600)
    .setExpirationTime(now - 60)
    .sign(secret);
}

describe('POST /checkout — validação, segurança e cálculo', () => {
  test('CHECKOUT-AUTH-001: sem autenticação retorna 401', async () => {
    const res = await checkoutRequest(undefined, checkoutBody([randomUUID()]));

    expect(res.status).toBe(401);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-AUTH-002: token inválido ou expirado retorna 401', async () => {
    const invalidRes = await checkoutRequest('token-invalido', checkoutBody([randomUUID()]));
    expect(invalidRes.status).toBe(401);

    const expiredRes = await checkoutRequest(
      await expiredToken(),
      checkoutBody([randomUUID()]),
    );
    expect(expiredRes.status).toBe(401);

    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-ORIGIN-001: Origin inválida retorna 403 sem criar pedido', async () => {
    const { accessToken } = await createUserSession();

    const res = await checkoutRequest(accessToken, checkoutBody([randomUUID()]), {
      origin: 'https://evil.example',
    });

    expect(res.status).toBe(403);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-ORIGIN-002: mutação sem Origin e sem Referer retorna 403', async () => {
    const { accessToken } = await createUserSession();

    const res = await checkoutRequest(accessToken, checkoutBody([randomUUID()]), {
      origin: null,
    });

    expect(res.status).toBe(403);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-JSON-001: Content-Type não-JSON retorna 415 sem criar pedido', async () => {
    const { accessToken } = await createUserSession();
    const productId = randomUUID();

    const res = await request(app)
      .post('/checkout')
      .set('Origin', ORIGIN)
      .set('Cookie', `${ACCESS_COOKIE}=${accessToken}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(res.status).toBe(415);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-EMPTY-001: usuário sem carrinho retorna 400 sem criar pedido', async () => {
    const { accessToken } = await createUserSession();

    const res = await checkoutRequest(accessToken, checkoutBody([randomUUID()]));

    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CHECKOUT-EMPTY-002: carrinho existente vazio retorna 400 e permanece', async () => {
    const { user, accessToken } = await createUserSession();
    const cart = await prisma.cart.create({ data: { userId: user.id } });

    const res = await checkoutRequest(accessToken, checkoutBody([randomUUID()]));

    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cart.findUnique({ where: { id: cart.id } })).not.toBeNull();
  });

  test('CHECKOUT-ITEMS-001: body sem item do carrinho retorna 400', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 2 });

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItems[0].id]),
    );

    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(2);
  });

  test('CHECKOUT-ITEMS-002: body com item extra não presente no carrinho retorna 400', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 1 });

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItems[0].id, randomUUID()]),
    );

    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-ITEMS-003: body com cartItemId duplicado retorna 400', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 1 });

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItems[0].id, cartItems[0].id]),
    );

    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-ITEMS-004: body com os mesmos cartItemIds em ordem diferente é aceito', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 2 });

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItems[1].id, cartItems[0].id]),
    );

    expect(res.status).toBe(201);
    expect(res.body.order.items).toHaveLength(2);
    expect(await prisma.cart.count()).toBe(0);
  });

  test('CHECKOUT-VALIDATION-001: endereço/cidade/UF/CEP inválidos retornam 400', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 1 });
    const base = checkoutBody([cartItems[0].id]);

    const invalidBodies = [
      { ...base, address: '' },
      { ...base, city: '' },
      { ...base, state: 'S' },
      { ...base, state: '12' },
      { ...base, zipCode: '0100' },
    ];

    for (const body of invalidBodies) {
      const res = await checkoutRequest(accessToken, body);
      expect(res.status).toBe(400);
    }

    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-VALIDATION-002: engraving inválido ou texto >14 chars retorna 400', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 1 });
    const cartItemId = cartItems[0].id;

    const invalidItems = [
      { cartItemId, engraving: true, engravingMale: 'João' },
      { cartItemId, engraving: true, engravingFemale: 'Maria' },
      { cartItemId, engraving: true },
      { cartItemId, engraving: true, engravingMale: 'A'.repeat(15), engravingFemale: 'Maria' },
      { cartItemId, engraving: true, engravingMale: 'João', engravingFemale: 'B'.repeat(15) },
    ];

    for (const item of invalidItems) {
      const res = await checkoutRequest(
        accessToken,
        checkoutBody([cartItemId], { items: [item] }),
      );
      expect(res.status).toBe(400);
    }

    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-VALIDATION-003: materialChoice inválido retorna 400', async () => {
    const { accessToken, cartItems } = await seedCart({ productCount: 1 });

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItems[0].id], {
        items: [{ cartItemId: cartItems[0].id, materialChoice: 'OURO' }],
      }),
    );

    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
  });

  test('CHECKOUT-PRICE-001: preço/quantidade/total no body são ignorados pelo servidor', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 50, stock: 5 });
    const addRes = await cartAddProduct(accessToken, product, 2);
    expect(addRes.status).toBe(200);
    const cartItem = addRes.body.cart.items[0];

    const body = checkoutBody([cartItem.id], {
      totalPrice: 1,
      shippingPrice: 0,
      items: [
        {
          cartItemId: cartItem.id,
          price: 0,
          unitPrice: 0,
          quantity: 99,
          materialChoice: 'PRATA_950',
          engraving: false,
        },
      ],
    });

    const res = await checkoutRequest(accessToken, body);

    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({
      totalPrice: '100.00',
      shippingPrice: '0.00',
    });
    expect(res.body.order.items[0]).toMatchObject({
      productId: product.id,
      unitPrice: '50.00',
      quantity: 2,
      sizes: [{ type: 'UNICO', size: '18.00' }],
    });
    expect(await sizeStock(product)).toBe(3);
  });

  test('CHECKOUT-MP-001: falha ao criar preferência retorna 502 sem pedido e preserva carrinho', async () => {
    const { user, accessToken, products, cartItems } = await seedCart({ productCount: 1 });
    const product = products[0];
    const cartBefore = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    mercadoPagoMock.createPreference.mockRejectedValue(new Error('MP indisponível'));

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItems[0].id]),
    );

    expect(res.status).toBe(502);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);
    expect(await sizeStock(product)).toBe(10);

    const cartAfter = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    expect(cartAfter).not.toBeNull();
    expect(cartAfter.items).toHaveLength(1);
    expect(cartAfter.items[0].productId).toBe(product.id);
    expect(cartBefore.items).toHaveLength(1);
  });

  test('CHECKOUT-CALC-001: múltiplos itens somam produtos sem frete e debitam cada estoque', async () => {
    const { accessToken } = await createUserSession();
    const firstProduct = await createProductFixture({ price: 19.99, stock: 5 });
    const secondProduct = await createProductFixture({ price: 0.1, stock: 4 });

    const addFirst = await cartAddProduct(accessToken, firstProduct, 2);
    const addSecond = await cartAddProduct(accessToken, secondProduct, 3);
    expect(addFirst.status).toBe(200);
    expect(addSecond.status).toBe(200);
    const firstItem = addFirst.body.cart.items.find(
      (item) => item.productId === firstProduct.id,
    );
    const secondItem = addSecond.body.cart.items.find(
      (item) => item.productId === secondProduct.id,
    );

    const body = checkoutBody([firstItem.id, secondItem.id], {
      items: [
        { cartItemId: firstItem.id, materialChoice: 'PRATA_925' },
        { cartItemId: secondItem.id, materialChoice: 'PRATA_950' },
      ],
    });

    const res = await checkoutRequest(accessToken, body);

    expect(res.status).toBe(201);
    expect(res.body.order.totalPrice).toBe('40.28');
    expect(res.body.order.shippingPrice).toBe('0.00');

    const itemsByProduct = Object.fromEntries(
      res.body.order.items.map((item) => [item.productId, item]),
    );
    expect(itemsByProduct[firstProduct.id]).toMatchObject({
      unitPrice: '19.99',
      quantity: 2,
    });
    expect(itemsByProduct[secondProduct.id]).toMatchObject({
      unitPrice: '0.10',
      quantity: 3,
    });

    expect(await sizeStock(firstProduct)).toBe(3);
    expect(await sizeStock(secondProduct)).toBe(1);
    expect(await prisma.cart.count()).toBe(0);
  });

  test('CHECKOUT-CART-001: checkout limpa apenas o carrinho do usuário autenticado', async () => {
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const productA = await createProductFixture({ price: 10, stock: 10 });
    const productB = await createProductFixture({ price: 20, stock: 10 });

    const addA = await cartAddProduct(userA.accessToken, productA, 1);
    const addB = await cartAddProduct(userB.accessToken, productB, 2);
    expect(addA.status).toBe(200);
    expect(addB.status).toBe(200);

    const res = await checkoutRequest(
      userA.accessToken,
      checkoutBody([addA.body.cart.items[0].id]),
    );
    expect(res.status).toBe(201);

    expect(await prisma.cart.findUnique({ where: { userId: userA.user.id } })).toBeNull();
    const cartB = await prisma.cart.findUnique({
      where: { userId: userB.user.id },
      include: { items: true },
    });
    expect(cartB).not.toBeNull();
    expect(cartB.items).toHaveLength(1);
    expect(cartB.items[0]).toMatchObject({
      productId: productB.id,
      quantity: 2,
    });
  });
});
