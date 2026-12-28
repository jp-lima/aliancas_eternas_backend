import {
  cartAddItem,
  cartAddProduct,
  cartClear,
  cartGet,
  cartPatchItem,
  cartRemoveItem,
  createProductFixture,
  createUserSession,
  ORIGIN,
  prisma,
} from './helpers/cart.js';

describe('Cart — Origin e CSRF', () => {
  test('CART-ORIGIN-001: GET /cart não exige Origin/Referer', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });
    await cartAddProduct(accessToken, product, 1);

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.cart.items).toHaveLength(1);
  });

  test('CART-ORIGIN-002: mutações com Origin inválida ou ausente retornam 403 sem efeitos', async () => {
    const { accessToken } = await createUserSession();
    const itemProduct = await createProductFixture({ price: 10, stock: 10 });
    const otherProduct = await createProductFixture({ price: 20, stock: 10 });
    const addRes = await cartAddProduct(accessToken, itemProduct, 2);
    expect(addRes.status).toBe(200);
    const cartId = addRes.body.cart.id;
    const itemId = addRes.body.cart.items[0].id;

    const responses = await Promise.all([
      cartAddItem(
        accessToken,
        {
          productId: otherProduct.id,
          sizeId: otherProduct.sizes[0].id,
          quantity: 1,
        },
        { origin: 'https://evil.example' },
      ),
      cartAddItem(
        accessToken,
        {
          productId: otherProduct.id,
          sizeId: otherProduct.sizes[0].id,
          quantity: 1,
        },
        { origin: null },
      ),
      cartPatchItem(
        accessToken,
        itemId,
        { quantity: 1 },
        { origin: 'https://evil.example' },
      ),
      cartRemoveItem(accessToken, itemId, { origin: null }),
      cartClear(accessToken, { origin: 'https://evil.example' }),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(403);
    }

    const cart = await prisma.cart.findUnique({
      where: { id: cartId },
      include: { items: true },
    });
    expect(cart).not.toBeNull();
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({
      productId: itemProduct.id,
      quantity: 2,
    });
  });

  test('CART-ORIGIN-003: Referer confiável é aceito como fallback em mutação', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ stock: 10 });

    const res = await cartAddItem(
      accessToken,
      {
        productId: product.id,
        sizeId: product.sizes[0].id,
        quantity: 1,
      },
      {
        origin: null,
        headers: { Referer: `${ORIGIN}/cart` },
      },
    );

    expect(res.status).toBe(200);
    expect(res.body.cart.items).toHaveLength(1);
    expect(res.body.cart.items[0].productId).toBe(product.id);
  });
});
