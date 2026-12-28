import request from 'supertest';
import { app } from '../../src/app.js';
import {
  cartAddProduct,
  cartGet,
  cartPatchItem,
  createProductFixture,
  createUserSession,
  ORIGIN,
  prisma,
} from './helpers/cart.js';

async function addItem(accessToken, product, quantity) {
  const res = await cartAddProduct(accessToken, product, quantity);
  expect(res.status).toBe(200);
  return res.body.cart;
}

describe('PATCH /cart/items/:itemId', () => {
  test('CART-PATCH-001: altera quantidade absoluta e recalcula totais preservando createdAt', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const cart = await addItem(accessToken, product, 2);
    const originalCreatedAt = cart.items[0].createdAt;
    const itemId = cart.items[0].id;

    const res = await cartPatchItem(accessToken, itemId, { quantity: 5 });

    expect(res.status).toBe(200);
    expect(res.body.cart.items).toHaveLength(1);
    expect(res.body.cart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 5,
      unitPrice: '10.00',
      subtotal: '50.00',
      available: true,
      createdAt: originalCreatedAt,
    });
    expect(res.body.cart.totalItems).toBe(5);
    expect(res.body.cart.totalPrice).toBe('50.00');

    const stored = await prisma.cartItem.findFirst();
    expect(stored.quantity).toBe(5);
  });

  test('CART-PATCH-002: quantidade no limite do estoque é aceita; acima retorna 409', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });
    const cart = await addItem(accessToken, product, 1);
    const itemId = cart.items[0].id;

    const atLimit = await cartPatchItem(accessToken, itemId, { quantity: 5 });
    expect(atLimit.status).toBe(200);
    expect(atLimit.body.cart.items[0]).toMatchObject({
      quantity: 5,
      available: true,
      subtotal: '50.00',
    });

    const overLimit = await cartPatchItem(accessToken, itemId, { quantity: 6 });
    expect(overLimit.status).toBe(409);

    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items[0].quantity).toBe(5);
    expect(getRes.body.cart.totalItems).toBe(5);
  });

  test('CART-PATCH-003: produto fora do carrinho retorna 404 sem criar item', async () => {
    const { accessToken } = await createUserSession();
    const itemProduct = await createProductFixture({ stock: 10 });
    const otherProduct = await createProductFixture({ stock: 10 });
    await addItem(accessToken, itemProduct, 1);

    const res = await cartPatchItem(accessToken, otherProduct.id, { quantity: 2 });

    expect(res.status).toBe(404);
    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items.map((item) => item.productId)).toEqual([itemProduct.id]);
    expect(await prisma.cartItem.count()).toBe(1);
  });

  test('CART-PATCH-004: usuário sem carrinho retorna 404 sem criar carrinho', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });

    const res = await cartPatchItem(accessToken, product.id, { quantity: 2 });

    expect(res.status).toBe(404);
    expect(await prisma.cart.count()).toBe(0);
  });

  test('CART-PATCH-005: produto inativado após inclusão retorna 404 sem alterar item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const cart = await addItem(accessToken, product, 2);

    await prisma.product.update({
      where: { id: product.id },
      data: { active: false },
    });

    const res = await cartPatchItem(accessToken, cart.items[0].id, { quantity: 3 });

    expect(res.status).toBe(404);
    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items[0]).toMatchObject({
      quantity: 2,
      available: false,
    });
  });

  test('CART-PATCH-006: produto hard-deletado (item em cascata) retorna 404 de item, sem 500', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });
    const cart = await addItem(accessToken, product, 2);
    const itemId = cart.items[0].id;

    await prisma.product.delete({ where: { id: product.id } });

    const res = await cartPatchItem(accessToken, itemId, { quantity: 3 });

    expect(res.status).toBe(404);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-PATCH-007: quantidade inválida retorna 400 sem alterar item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const cart = await addItem(accessToken, product, 2);
    const itemId = cart.items[0].id;

    const invalidBodies = [
      {},
      { quantity: 0 },
      { quantity: -1 },
      { quantity: 1.5 },
      { quantity: '2' },
    ];

    for (const body of invalidBodies) {
      const res = await cartPatchItem(accessToken, itemId, body);
      expect(res.status).toBe(400);
    }

    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items[0].quantity).toBe(2);
    expect(getRes.body.cart.totalPrice).toBe('20.00');
  });

  test('CART-PATCH-008: itemId inválido no path retorna 400', async () => {
    const { accessToken } = await createUserSession();

    const res = await cartPatchItem(accessToken, 'nao-uuid', { quantity: 2 });

    expect(res.status).toBe(400);
  });

  test('CART-PATCH-009: Content-Type não-JSON retorna 415 sem alterar item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const cart = await addItem(accessToken, product, 2);

    const res = await request(app)
      .patch(`/cart/items/${cart.items[0].id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', `access_token=${accessToken}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(res.status).toBe(415);
    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items[0].quantity).toBe(2);
  });
});
