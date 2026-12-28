import {
  cartAddItem,
  cartGet,
  cartPatchItem,
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';

function findSize(product, type, size) {
  return product.sizes.find(
    (item) => item.type === type && Number(item.size) === size,
  );
}

describe('Cart — seleção de medidas e produto par', () => {
  test('CART-SIZE-001: produto solitário permite medidas diferentes em linhas separadas e soma mesma medida', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({
      price: 10,
      sizes: [
        { type: 'UNICO', size: 16, stock: 3 },
        { type: 'UNICO', size: 18, stock: 2 },
      ],
    });
    const size16 = findSize(product, 'UNICO', 16);
    const size18 = findSize(product, 'UNICO', 18);

    const first = await cartAddItem(accessToken, {
      productId: product.id,
      sizeId: size16.id,
      quantity: 2,
    });
    expect(first.status).toBe(200);
    expect(first.body.cart.items).toHaveLength(1);
    expect(first.body.cart.items[0]).toMatchObject({
      quantity: 2,
      available: true,
      sizes: [{ id: size16.id, type: 'UNICO', size: '16.00', stock: 3 }],
    });

    const second = await cartAddItem(accessToken, {
      productId: product.id,
      sizeId: size18.id,
      quantity: 1,
    });
    expect(second.status).toBe(200);
    expect(second.body.cart.items).toHaveLength(2);
    expect(second.body.cart.totalItems).toBe(3);
    expect(second.body.cart.totalPrice).toBe('30.00');

    const sameSize = await cartAddItem(accessToken, {
      productId: product.id,
      sizeId: size16.id,
      quantity: 1,
    });
    expect(sameSize.status).toBe(200);
    expect(sameSize.body.cart.items).toHaveLength(2);
    const item16 = sameSize.body.cart.items.find((item) =>
      item.sizes.some((size) => size.id === size16.id),
    );
    expect(item16).toMatchObject({ quantity: 3, available: true });

    const overSize16 = await cartAddItem(accessToken, {
      productId: product.id,
      sizeId: size16.id,
      quantity: 1,
    });
    expect(overSize16.status).toBe(409);
    expect(await prisma.cartItem.count()).toBe(2);
  });

  test('CART-SIZE-002: par exige FEMININO/MASCULINO e quantity é quantidade de pares', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({
      price: 50,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 16, stock: 5 },
        { type: 'MASCULINO', size: 18, stock: 3 },
        { type: 'MASCULINO', size: 20, stock: 1 },
      ],
    });
    const female16 = findSize(product, 'FEMININO', 16);
    const male18 = findSize(product, 'MASCULINO', 18);
    const male20 = findSize(product, 'MASCULINO', 20);

    const addPairs = await cartAddItem(accessToken, {
      productId: product.id,
      femaleSizeId: female16.id,
      maleSizeId: male18.id,
      quantity: 2,
    });
    expect(addPairs.status).toBe(200);
    expect(addPairs.body.cart.items).toHaveLength(1);
    expect(addPairs.body.cart.items[0]).toMatchObject({
      quantity: 2,
      available: true,
      sizes: [
        { id: female16.id, type: 'FEMININO', size: '16.00', stock: 5 },
        { id: male18.id, type: 'MASCULINO', size: '18.00', stock: 3 },
      ],
    });

    const toLimit = await cartAddItem(accessToken, {
      productId: product.id,
      femaleSizeId: female16.id,
      maleSizeId: male18.id,
      quantity: 1,
    });
    expect(toLimit.status).toBe(200);
    expect(toLimit.body.cart.items[0]).toMatchObject({
      quantity: 3,
      available: true,
    });

    const overMale = await cartAddItem(accessToken, {
      productId: product.id,
      femaleSizeId: female16.id,
      maleSizeId: male18.id,
      quantity: 1,
    });
    expect(overMale.status).toBe(409);

    const otherCombination = await cartAddItem(accessToken, {
      productId: product.id,
      femaleSizeId: female16.id,
      maleSizeId: male20.id,
      quantity: 1,
    });
    expect(otherCombination.status).toBe(200);
    expect(otherCombination.body.cart.items).toHaveLength(2);
    expect(otherCombination.body.cart.totalItems).toBe(4);
  });

  test('CART-SIZE-003: par aceita mesmo tamanho em mm para FEMININO e MASCULINO', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({
      price: 30,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 18, stock: 2 },
        { type: 'MASCULINO', size: 18, stock: 2 },
      ],
    });
    const female = findSize(product, 'FEMININO', 18);
    const male = findSize(product, 'MASCULINO', 18);

    const res = await cartAddItem(accessToken, {
      productId: product.id,
      femaleSizeId: female.id,
      maleSizeId: male.id,
      quantity: 2,
    });

    expect(res.status).toBe(200);
    expect(res.body.cart.items).toHaveLength(1);
    expect(res.body.cart.items[0].sizes).toEqual([
      { id: female.id, type: 'FEMININO', size: '18.00', stock: 2 },
      { id: male.id, type: 'MASCULINO', size: '18.00', stock: 2 },
    ]);
    expect(res.body.cart.items[0].available).toBe(true);
  });

  test('CART-SIZE-004: rejeita seleções inválidas, tipos trocados e medidas de outro produto', async () => {
    const { accessToken } = await createUserSession();
    const solitary = await createProductFixture({
      price: 10,
      sizes: [{ type: 'UNICO', size: 16, stock: 5 }],
    });
    const pair = await createProductFixture({
      price: 20,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 16, stock: 5 },
        { type: 'MASCULINO', size: 18, stock: 5 },
      ],
    });
    const unico = solitary.sizes[0];
    const female = findSize(pair, 'FEMININO', 16);
    const male = findSize(pair, 'MASCULINO', 18);

    const invalidBodies = [
      { productId: pair.id, sizeId: female.id, quantity: 1 },
      { productId: solitary.id, quantity: 1 },
      { productId: solitary.id, sizeId: female.id, quantity: 1 },
      { productId: solitary.id, sizeId: unico.id, femaleSizeId: female.id, quantity: 1 },
      { productId: pair.id, femaleSizeId: female.id, quantity: 1 },
      { productId: pair.id, femaleSizeId: male.id, maleSizeId: male.id, quantity: 1 },
      { productId: pair.id, femaleSizeId: female.id, maleSizeId: female.id, quantity: 1 },
      { productId: pair.id, femaleSizeId: unico.id, maleSizeId: male.id, quantity: 1 },
    ];

    for (const body of invalidBodies) {
      const res = await cartAddItem(accessToken, body);
      expect(res.status).toBe(400);
    }

    expect(await prisma.cartItem.count()).toBe(0);
  });

  test('CART-SIZE-005: PATCH de quantidade revalida o estoque das duas medidas do par', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({
      price: 20,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 16, stock: 5 },
        { type: 'MASCULINO', size: 18, stock: 3 },
      ],
    });
    const female = findSize(product, 'FEMININO', 16);
    const male = findSize(product, 'MASCULINO', 18);

    const add = await cartAddItem(accessToken, {
      productId: product.id,
      femaleSizeId: female.id,
      maleSizeId: male.id,
      quantity: 1,
    });
    const itemId = add.body.cart.items[0].id;

    const toLimit = await cartPatchItem(accessToken, itemId, { quantity: 3 });
    expect(toLimit.status).toBe(200);
    expect(toLimit.body.cart.items[0]).toMatchObject({
      quantity: 3,
      available: true,
    });

    const overMaleStock = await cartPatchItem(accessToken, itemId, { quantity: 4 });
    expect(overMaleStock.status).toBe(409);

    const cart = await cartGet(accessToken);
    expect(cart.body.cart.items[0].quantity).toBe(3);
  });
});
