import {
  cartAddItem,
  cartAddProduct,
  cartGet,
  cartRemoveItem,
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';

describe('GET /cart', () => {
  test('CART-GET-001: sem autenticação ou com token inválido retorna 401', async () => {
    const withoutCookie = await cartGet();
    expect(withoutCookie.status).toBe(401);

    const invalidToken = await cartGet('token-invalido');
    expect(invalidToken.status).toBe(401);

    expect(await prisma.cart.count()).toBe(0);
  });

  test('CART-GET-002: usuário sem carrinho recebe { cart: {} } e nenhum registro é criado', async () => {
    const { accessToken } = await createUserSession();

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ cart: {} });
    expect(await prisma.cart.count()).toBe(0);
  });

  test('CART-GET-003: carrinho com itens retorna shape completo, ordem e totais', async () => {
    const { user, accessToken } = await createUserSession();
    const firstProduct = await createProductFixture({
      name: 'Aliança A',
      sku: 'SKU-ADMIN-A',
      price: 299.9,
      stock: 10,
      occasion: ['CASAMENTO'],
      media: [
        { position: 2, imageUrl: 'https://example.com/2.jpg' },
        { position: 0, imageUrl: 'https://example.com/0.jpg' },
      ],
    });
    const secondProduct = await createProductFixture({
      name: 'Aliança B',
      price: 100,
      stock: 5,
      occasion: ['NAMORO'],
    });

    await prisma.cart.create({
      data: {
        userId: user.id,
        items: {
          create: [
            {
              productId: firstProduct.id,
              quantity: 2,
              createdAt: new Date('2026-12-26T12:00:00.000Z'),
              sizes: {
                create: [{ productSizeId: firstProduct.sizes[0].id }],
              },
            },
            {
              productId: secondProduct.id,
              quantity: 1,
              createdAt: new Date('2026-12-26T12:01:00.000Z'),
              sizes: {
                create: [{ productSizeId: secondProduct.sizes[0].id }],
              },
            },
          ],
        },
      },
    });

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    const { cart } = res.body;
    expect(cart).toMatchObject({
      totalItems: 3,
      totalPrice: '699.80',
    });
    expect(cart.id).toEqual(expect.any(String));
    expect(cart.createdAt).toEqual(expect.any(String));
    expect(cart.updatedAt).toEqual(expect.any(String));
    expect(cart.items).toHaveLength(2);

    const [first, second] = cart.items;
    expect(first).toMatchObject({
      productId: firstProduct.id,
      quantity: 2,
      unitPrice: '299.90',
      subtotal: '599.80',
      available: true,
      createdAt: '2026-12-26T12:00:00.000Z',
    });
    expect(first.id).toEqual(expect.any(String));
    expect(first.product).not.toHaveProperty('sku');
    expect(first.product).not.toHaveProperty('active');
    expect(first.product).toMatchObject({
      id: firstProduct.id,
      name: 'Aliança A',
      slug: firstProduct.slug,
      description: firstProduct.description,
      price: '299.90',
      material: 'PRATA',
      occasion: ['CASAMENTO'],
      pair: false,
      sizes: [
        {
          id: firstProduct.sizes[0].id,
          type: 'UNICO',
          size: '18.00',
          stock: 10,
        },
      ],
      engravingAvailable: false,
    });
    expect(first.product).not.toHaveProperty('size');
    expect(first.product).not.toHaveProperty('stock');
    expect(first.product).not.toHaveProperty('weight');
    expect(first.sizes).toEqual([
      {
        id: firstProduct.sizes[0].id,
        type: 'UNICO',
        size: '18.00',
        stock: 10,
      },
    ]);
    expect(first.product.media.map((m) => m.position)).toEqual([0, 2]);
    expect(first.product.media[0]).toMatchObject({
      position: 0,
      imageUrl: 'https://example.com/0.jpg',
    });

    expect(second).toMatchObject({
      productId: secondProduct.id,
      quantity: 1,
      unitPrice: '100.00',
      subtotal: '100.00',
      available: true,
    });
  });

  test('CART-GET-004: available segue active/estoque e totais incluem indisponíveis', async () => {
    const { user, accessToken } = await createUserSession();
    const availableProduct = await createProductFixture({
      name: 'OK',
      price: 10,
      stock: 5,
      active: true,
    });
    const lowStockProduct = await createProductFixture({
      name: 'Baixo estoque',
      price: 20,
      stock: 5,
      active: true,
    });
    const inactiveProduct = await createProductFixture({
      name: 'Inativo',
      price: 5,
      stock: 10,
      active: false,
    });
    const zeroStockProduct = await createProductFixture({
      name: 'Sem estoque',
      price: 10,
      stock: 0,
      active: true,
    });

    await prisma.cart.create({
      data: {
        userId: user.id,
        items: {
          create: [
            {
              productId: availableProduct.id,
              quantity: 5,
              sizes: { create: [{ productSizeId: availableProduct.sizes[0].id }] },
            },
            {
              productId: lowStockProduct.id,
              quantity: 6,
              sizes: { create: [{ productSizeId: lowStockProduct.sizes[0].id }] },
            },
            {
              productId: inactiveProduct.id,
              quantity: 1,
              sizes: { create: [{ productSizeId: inactiveProduct.sizes[0].id }] },
            },
            {
              productId: zeroStockProduct.id,
              quantity: 1,
              sizes: { create: [{ productSizeId: zeroStockProduct.sizes[0].id }] },
            },
          ],
        },
      },
    });

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    const itemsByProduct = Object.fromEntries(
      res.body.cart.items.map((item) => [item.productId, item]),
    );
    expect(itemsByProduct[availableProduct.id].available).toBe(true);
    expect(itemsByProduct[lowStockProduct.id].available).toBe(false);
    expect(itemsByProduct[inactiveProduct.id].available).toBe(false);
    expect(itemsByProduct[zeroStockProduct.id].available).toBe(false);
    expect(res.body.cart.items).toHaveLength(4);
    expect(res.body.cart.totalItems).toBe(13);
    expect(res.body.cart.totalPrice).toBe('185.00');
  });

  test('CART-GET-005: mudança de preço do produto reflete no carrinho (sem snapshot)', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 299.9, stock: 10 });

    const addRes = await cartAddProduct(accessToken, product, 2);
    expect(addRes.status).toBe(200);

    await prisma.product.update({
      where: { id: product.id },
      data: { price: 349.9 },
    });

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    const item = res.body.cart.items[0];
    expect(item).toMatchObject({
      unitPrice: '349.90',
      subtotal: '699.80',
    });
    expect(res.body.cart.totalPrice).toBe('699.80');
  });

  test('CART-GET-006: produto hard-deletado remove o item por cascata e mantém carrinho vazio', async () => {
    const { user, accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 50, stock: 5 });

    const addRes = await cartAddProduct(accessToken, product, 2);
    expect(addRes.status).toBe(200);
    const cartId = addRes.body.cart.id;

    await prisma.product.delete({ where: { id: product.id } });

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.cart).toMatchObject({
      id: cartId,
      items: [],
      totalItems: 0,
      totalPrice: '0.00',
    });
    expect(await prisma.cartItem.count()).toBe(0);
    expect(await prisma.cart.count({ where: { userId: user.id } })).toBe(1);
  });

  test('CART-GET-007: carrinho existente vazio após remover o último item', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({ price: 10, stock: 5 });

    const addRes = await cartAddProduct(accessToken, product, 1);
    expect(addRes.status).toBe(200);
    const cartId = addRes.body.cart.id;
    const itemId = addRes.body.cart.items[0].id;

    const removeRes = await cartRemoveItem(accessToken, itemId);
    expect(removeRes.status).toBe(204);

    const res = await cartGet(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.cart).toMatchObject({
      id: cartId,
      items: [],
      totalItems: 0,
      totalPrice: '0.00',
    });
  });
});
