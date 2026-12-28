import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import {
  cartAddProduct,
  cartGet,
  cartRemoveItem,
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

describe('DELETE /cart/items/:itemId', () => {
  test('CART-REMOVE-001: remover item válido retorna 204 e mantém os demais', async () => {
    const { accessToken } = await createUserSession();
    const firstProduct = await createProductFixture({ price: 10, stock: 10 });
    const secondProduct = await createProductFixture({ price: 20, stock: 10 });
    const firstCart = await addItem(accessToken, firstProduct, 2);
    await addItem(accessToken, secondProduct, 1);

    const res = await cartRemoveItem(accessToken, firstCart.items[0].id);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');

    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items).toHaveLength(1);
    expect(getRes.body.cart.items[0]).toMatchObject({
      productId: secondProduct.id,
      quantity: 1,
      subtotal: '20.00',
    });
    expect(getRes.body.cart.totalItems).toBe(1);
    expect(getRes.body.cart.totalPrice).toBe('20.00');
    expect(await prisma.cartItem.count()).toBe(1);
  });

  test('CART-REMOVE-002: remover o único item mantém carrinho vazio existente', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const cart = await addItem(accessToken, product, 1);

    const res = await cartRemoveItem(accessToken, cart.items[0].id);
    expect(res.status).toBe(204);

    const getRes = await cartGet(accessToken);
    expect(getRes.status).toBe(200);
    expect(getRes.body.cart).toMatchObject({
      id: cart.id,
      items: [],
      totalItems: 0,
      totalPrice: '0.00',
    });
  });

  test('CART-REMOVE-003: item fora do carrinho retorna 404 sem alterar os demais', async () => {
    const { accessToken } = await createUserSession();
    const itemProduct = await createProductFixture({ price: 10, stock: 10 });
    const otherProduct = await createProductFixture({ price: 20, stock: 10 });
    await addItem(accessToken, itemProduct, 1);

    const res = await cartRemoveItem(accessToken, otherProduct.id);

    expect(res.status).toBe(404);
    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart.items.map((item) => item.productId)).toEqual([itemProduct.id]);
    expect(await prisma.cartItem.count()).toBe(1);
  });

  test('CART-REMOVE-004: usuário sem carrinho retorna 404 sem criar registro', async () => {
    const { accessToken } = await createUserSession();

    const res = await cartRemoveItem(accessToken, randomUUID());

    expect(res.status).toBe(404);
    expect(await prisma.cart.count()).toBe(0);
  });

  test('CART-REMOVE-005: itemId inválido no path retorna 400', async () => {
    const { accessToken } = await createUserSession();

    const res = await cartRemoveItem(accessToken, 'nao-uuid');

    expect(res.status).toBe(400);
  });

  test('CART-REMOVE-006: DELETE item não exige Content-Type JSON', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 10 });
    const cart = await addItem(accessToken, product, 1);

    const res = await request(app)
      .delete(`/cart/items/${cart.items[0].id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', `access_token=${accessToken}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(res.status).toBe(204);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-REMOVE-007: produto hard-deletado retorna 404 no DELETE do item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });
    const cart = await addItem(accessToken, product, 1);
    const itemId = cart.items[0].id;

    await prisma.product.delete({ where: { id: product.id } });

    const res = await cartRemoveItem(accessToken, itemId);

    expect(res.status).toBe(404);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-REMOVE-008: repetir remoção do mesmo item retorna 204 e depois 404', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });
    const cart = await addItem(accessToken, product, 1);
    const itemId = cart.items[0].id;

    const first = await cartRemoveItem(accessToken, itemId);
    const second = await cartRemoveItem(accessToken, itemId);

    expect(first.status).toBe(204);
    expect(second.status).toBe(404);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-REMOVE-009: remover item de produto inativo é permitido', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });
    const cart = await addItem(accessToken, product, 2);

    await prisma.product.update({
      where: { id: product.id },
      data: { active: false },
    });

    const res = await cartRemoveItem(accessToken, cart.items[0].id);

    expect(res.status).toBe(204);
    expect(await prisma.cartItem.count()).toBe(0);

    const getRes = await cartGet(accessToken);
    expect(getRes.body.cart).toMatchObject({
      items: [],
      totalItems: 0,
      totalPrice: '0.00',
    });
  });
});
