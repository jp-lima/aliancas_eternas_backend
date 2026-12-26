import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { env } from '../../src/config/env.js';
import { createUserFixture } from './helpers/auth.js';
import {
  cartAddItem,
  cartClear,
  cartGet,
  cartPatchItem,
  cartRemoveItem,
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';

const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

async function expiredAccessToken() {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({ role: 'USER' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject('user-1')
    .setIssuer('aliancas-eternas')
    .setAudience('aliancas-eternas-web')
    .setIssuedAt(now - 3600)
    .setExpirationTime(now - 60)
    .sign(secret);
}

describe('Cart — autenticação e isolamento', () => {
  test('CART-AUTH-001: todas as rotas exigem autenticação', async () => {
    const productId = randomUUID();

    const responses = await Promise.all([
      cartGet(),
      cartAddItem(undefined, { productId, quantity: 1 }),
      cartPatchItem(undefined, productId, { quantity: 1 }),
      cartRemoveItem(undefined, productId),
      cartClear(undefined),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
    }
    expect(await prisma.cart.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-AUTH-002: access token malformado ou expirado retorna 401', async () => {
    const malformedGet = await cartGet('token-invalido');
    expect(malformedGet.status).toBe(401);

    const expiredToken = await expiredAccessToken();
    const expiredAdd = await cartAddItem(expiredToken, {
      productId: randomUUID(),
      quantity: 1,
    });
    expect(expiredAdd.status).toBe(401);

    expect(await prisma.cart.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-AUTH-003: usuário B não enxerga o carrinho do usuário A', async () => {
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const product = await createProductFixture({ price: 10, stock: 10 });

    const addRes = await cartAddItem(userA.accessToken, {
      productId: product.id,
      quantity: 2,
    });
    expect(addRes.status).toBe(200);
    const cartAId = addRes.body.cart.id;

    const responseB = await cartGet(userB.accessToken);

    expect(responseB.status).toBe(200);
    expect(responseB.body).toEqual({ cart: {} });
    expect(JSON.stringify(responseB.body)).not.toContain(cartAId);

    const responseA = await cartGet(userA.accessToken);
    expect(responseA.body.cart.id).toBe(cartAId);
    expect(responseA.body.cart.items[0]).toMatchObject({
      productId: product.id,
      quantity: 2,
    });
  });

  test('CART-AUTH-004: usuário B não altera nem limpa o carrinho de A; cart próprio é separado', async () => {
    const userA = await createUserSession({ email: 'a@example.com' });
    const userB = await createUserSession({ email: 'b@example.com' });
    const product = await createProductFixture({ price: 10, stock: 10 });

    const addA = await cartAddItem(userA.accessToken, {
      productId: product.id,
      quantity: 2,
    });
    expect(addA.status).toBe(200);
    const cartAId = addA.body.cart.id;

    const patchB = await cartPatchItem(userB.accessToken, product.id, { quantity: 5 });
    const removeB = await cartRemoveItem(userB.accessToken, product.id);
    const clearB = await cartClear(userB.accessToken);

    expect(patchB.status).toBe(404);
    expect(removeB.status).toBe(404);
    expect(clearB.status).toBe(404);

    const itemA = await prisma.cartItem.findFirst({ where: { cartId: cartAId } });
    expect(itemA.quantity).toBe(2);
    expect(await prisma.cart.count()).toBe(1);

    const addB = await cartAddItem(userB.accessToken, {
      productId: product.id,
      quantity: 1,
    });

    expect(addB.status).toBe(200);
    expect(addB.body.cart.id).not.toBe(cartAId);

    const carts = await prisma.cart.findMany({ include: { items: true } });
    expect(carts).toHaveLength(2);
    const cartA = carts.find((cart) => cart.id === cartAId);
    const cartB = carts.find((cart) => cart.id !== cartAId);
    expect(cartA.items[0].quantity).toBe(2);
    expect(cartB.items[0].quantity).toBe(1);

    const otherUser = await createUserFixture({ email: 'sem-carrinho@example.com' });
    expect(
      await prisma.cart.findUnique({ where: { userId: otherUser.id } }),
    ).toBeNull();
  });
});
