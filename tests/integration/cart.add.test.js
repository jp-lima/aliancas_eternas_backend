import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { createUserFixture } from './helpers/auth.js';
import {
  cartAddItem,
  cartGet,
  createProductFixture,
  createUserSession,
  ORIGIN,
  prisma,
} from './helpers/cart.js';

describe('POST /cart/items', () => {
  test('CART-ADD-001: adicionar primeiro item cria carrinho e item corretamente', async () => {
    const { user, accessToken } = await createUserSession();
    const product = await createProductFixture({
      price: 299.9,
      stock: 10,
      sku: 'SKU-1',
    });

    const res = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 2,
    });

    expect(res.status).toBe(200);
    const { cart } = res.body;
    expect(cart).toMatchObject({
      totalItems: 2,
      totalPrice: '599.80',
    });
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 2,
      unitPrice: '299.90',
      subtotal: '599.80',
      available: true,
    });
    expect(cart.items[0].product).not.toHaveProperty('sku');
    expect(cart.items[0].product).not.toHaveProperty('active');

    const storedCart = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    expect(storedCart).not.toBeNull();
    expect(storedCart.items).toHaveLength(1);
    expect(storedCart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 2,
    });
  });

  test('CART-ADD-002: adicionar segundo produto anexa e ordena por createdAt asc', async () => {
    const { accessToken } = await createUserSession();
    const firstProduct = await createProductFixture({ price: 10, stock: 10 });
    const secondProduct = await createProductFixture({ price: 20, stock: 10 });

    const firstRes = await cartAddItem(accessToken, {
      productId: firstProduct.id,
      quantity: 1,
    });
    expect(firstRes.status).toBe(200);

    await prisma.cartItem.update({
      where: {
        cartId_productId: {
          cartId: firstRes.body.cart.id,
          productId: firstProduct.id,
        },
      },
      data: { createdAt: new Date('2020-01-01T00:00:00.000Z') },
    });

    const secondRes = await cartAddItem(accessToken, {
      productId: secondProduct.id,
      quantity: 2,
    });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.cart.items.map((item) => item.productId)).toEqual([
      firstProduct.id,
      secondProduct.id,
    ]);
    expect(secondRes.body.cart.totalItems).toBe(3);
    expect(secondRes.body.cart.totalPrice).toBe('50.00');
  });

  test('CART-ADD-003: repetir produto soma quantidade e aceita o limite exato do estoque', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });

    const firstRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 3,
    });
    expect(firstRes.status).toBe(200);

    const secondRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 2,
    });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.cart.items).toHaveLength(1);
    expect(secondRes.body.cart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 5,
      available: true,
      unitPrice: '10.00',
      subtotal: '50.00',
    });
    expect(secondRes.body.cart.totalItems).toBe(5);
    expect(secondRes.body.cart.totalPrice).toBe('50.00');
    expect(await prisma.cartItem.count()).toBe(1);
  });

  test('CART-ADD-004: quantidade acima do estoque na criação retorna 409 sem item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 2 });

    const res = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 3,
    });

    expect(res.status).toBe(409);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-ADD-005: soma que excede o estoque retorna 409 sem alterar quantidade', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });

    const firstRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 4,
    });
    expect(firstRes.status).toBe(200);

    const overflowRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 2,
    });

    expect(overflowRes.status).toBe(409);
    const item = await prisma.cartItem.findFirst();
    expect(item.quantity).toBe(4);

    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items[0]).toMatchObject({
      quantity: 4,
      subtotal: '40.00',
    });
    expect(getRes.body.cart.totalItems).toBe(4);
    expect(getRes.body.cart.totalPrice).toBe('40.00');
  });

  test('CART-ADD-006: produto inexistente retorna 404 sem item', async () => {
    const { accessToken } = await createUserSession();

    const res = await cartAddItem(accessToken, {
      productId: randomUUID(),
      quantity: 1,
    });

    expect(res.status).toBe(404);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-ADD-007: produto inativo retorna 404 sem item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ active: false, stock: 10 });

    const res = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 1,
    });

    expect(res.status).toBe(404);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-ADD-008: validação de body inválido retorna 400 sem item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });

    const invalidBodies = [
      {},
      { productId: product.id },
      { quantity: 1 },
      { productId: 'nao-uuid', quantity: 1 },
      { productId: product.id, quantity: 0 },
      { productId: product.id, quantity: -1 },
      { productId: product.id, quantity: 1.5 },
      { productId: product.id, quantity: '2' },
    ];

    for (const body of invalidBodies) {
      const res = await cartAddItem(accessToken, body);
      expect(res.status).toBe(400);
    }

    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-ADD-009: Content-Type não-JSON retorna 415 sem item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });

    const formRes = await request(app)
      .post('/cart/items')
      .set('Origin', ORIGIN)
      .set('Cookie', `access_token=${accessToken}`)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(`productId=${product.id}&quantity=1`);

    const textRes = await request(app)
      .post('/cart/items')
      .set('Origin', ORIGIN)
      .set('Cookie', `access_token=${accessToken}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(formRes.status).toBe(415);
    expect(textRes.status).toBe(415);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-ADD-010: campos extras no body não alteram dono, preço ou estoque', async () => {
    const { user, accessToken } = await createUserSession();
    const otherUser = await createUserFixture({ email: 'outro@example.com' });
    const product = await createProductFixture({ price: 10, stock: 2 });

    const res = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 1,
      userId: otherUser.id,
      price: 0,
      stock: 999,
      unitPrice: 0,
    });

    expect(res.status).toBe(200);
    expect(res.body.cart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 1,
      unitPrice: '10.00',
      subtotal: '10.00',
    });

    const storedCart = await prisma.cart.findUnique({
      where: { id: res.body.cart.id },
    });
    expect(storedCart.userId).toBe(user.id);

    const otherCart = await prisma.cart.findUnique({
      where: { userId: otherUser.id },
    });
    expect(otherCart).toBeNull();
  });

  test('CART-ADD-011: produto inativado após inclusão não aceita nova adição', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });

    const firstRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 2,
    });
    expect(firstRes.status).toBe(200);

    await prisma.product.update({
      where: { id: product.id },
      data: { active: false },
    });

    const retryRes = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 1,
    });

    expect(retryRes.status).toBe(404);

    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items).toHaveLength(1);
    expect(getRes.body.cart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 2,
      available: false,
    });
  });

  test('CART-ADD-012: produto com estoque zero retorna 409 sem item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 0 });

    const res = await cartAddItem(accessToken, {
      productId: product.id,
      quantity: 1,
    });

    expect(res.status).toBe(409);
    expect(await prisma.cartItem.count()).toBe(0);
  });
});
