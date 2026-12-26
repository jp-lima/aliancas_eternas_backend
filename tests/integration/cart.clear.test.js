import request from 'supertest';
import { app } from '../../src/app.js';
import {
  cartAddItem,
  cartClear,
  cartGet,
  createProductFixture,
  createUserSession,
  ORIGIN,
  prisma,
} from './helpers/cart.js';

describe('DELETE /cart', () => {
  test('CART-CLEAR-001: limpar carrinho com itens remove carrinho e itens em cascata', async () => {
    const { user, accessToken } = await createUserSession();
    const firstProduct = await createProductFixture({ stock: 10 });
    const secondProduct = await createProductFixture({ stock: 10 });
    await cartAddItem(accessToken, { productId: firstProduct.id, quantity: 1 });
    await cartAddItem(accessToken, { productId: secondProduct.id, quantity: 2 });

    const res = await cartClear(accessToken);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await prisma.cart.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.cartItem.count()).toBe(0);

    const getRes = await cartGet(accessToken);
    expect(getRes.status).toBe(200);
    expect(getRes.body).toEqual({ cart: {} });
  });

  test('CART-CLEAR-002: limpar sem carrinho retorna 404 sem criar registro', async () => {
    const { accessToken } = await createUserSession();

    const res = await cartClear(accessToken);

    expect(res.status).toBe(404);
    expect(await prisma.cart.count()).toBe(0);
  });

  test('CART-CLEAR-003: DELETE /cart não exige Content-Type JSON', async () => {
    const { user, accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });
    await cartAddItem(accessToken, { productId: product.id, quantity: 1 });

    const res = await request(app)
      .delete('/cart')
      .set('Origin', ORIGIN)
      .set('Cookie', `access_token=${accessToken}`)
      .set('Content-Type', 'text/plain')
      .send('x');

    expect(res.status).toBe(204);
    expect(await prisma.cart.count({ where: { userId: user.id } })).toBe(0);
  });

  test('CART-CLEAR-004: limpar carrinho vazio existente retorna 204', async () => {
    const { user, accessToken } = await createUserSession();
    await prisma.cart.create({ data: { userId: user.id } });

    const res = await cartClear(accessToken);

    expect(res.status).toBe(204);
    expect(await prisma.cart.count()).toBe(0);

    const getRes = await cartGet(accessToken);
    expect(getRes.body).toEqual({ cart: {} });
  });
});
