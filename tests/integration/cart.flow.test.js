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

describe('Cart — fluxo completo e concorrência', () => {
  test('CART-FLOW-001: ciclo completo add → add → get → patch → remove → get → clear → get', async () => {
    const { accessToken } = await createUserSession();
    const productA = await createProductFixture({ price: 10, stock: 10 });
    const productB = await createProductFixture({ price: 20, stock: 10 });

    expect(
      (await cartAddItem(accessToken, { productId: productA.id, quantity: 2 })).status,
    ).toBe(200);
    expect(
      (await cartAddItem(accessToken, { productId: productB.id, quantity: 1 })).status,
    ).toBe(200);

    const get1 = await cartGet(accessToken);
    expect(get1.status).toBe(200);
    expect(get1.body.cart.items).toHaveLength(2);
    expect(get1.body.cart.totalItems).toBe(3);
    expect(get1.body.cart.totalPrice).toBe('40.00');

    const patch = await cartPatchItem(accessToken, productA.id, { quantity: 5 });
    expect(patch.status).toBe(200);
    expect(patch.body.cart.totalItems).toBe(6);
    expect(patch.body.cart.totalPrice).toBe('70.00');

    expect((await cartRemoveItem(accessToken, productB.id)).status).toBe(204);

    const get2 = await cartGet(accessToken);
    expect(get2.status).toBe(200);
    expect(get2.body.cart.items).toHaveLength(1);
    expect(get2.body.cart.items[0]).toMatchObject({
      productId: productA.id,
      quantity: 5,
      subtotal: '50.00',
    });
    expect(get2.body.cart.totalItems).toBe(5);
    expect(get2.body.cart.totalPrice).toBe('50.00');

    expect((await cartClear(accessToken)).status).toBe(204);

    const get3 = await cartGet(accessToken);
    expect(get3.status).toBe(200);
    expect(get3.body).toEqual({ cart: {} });
  });

  test('CART-CONC-001: criação concorrente de carrinho resulta em um carrinho com os dois itens', async () => {
    const { user, accessToken } = await createUserSession();
    const productA = await createProductFixture({ stock: 10 });
    const productB = await createProductFixture({ stock: 10 });

    const [first, second] = await Promise.all([
      cartAddItem(accessToken, { productId: productA.id, quantity: 1 }),
      cartAddItem(accessToken, { productId: productB.id, quantity: 1 }),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await prisma.cart.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.cartItem.count()).toBe(2);

    const getRes = await cartGet(accessToken);
    expect(getRes.status).toBe(200);
    expect(
      getRes.body.cart.items.map((item) => item.productId).sort(),
    ).toEqual([productA.id, productB.id].sort());
  });
});
