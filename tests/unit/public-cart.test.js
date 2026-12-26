import { toPublicCart } from '../../src/utils/public-cart.js';

const createdAt = new Date('2026-12-26T12:00:00.000Z');
const updatedAt = new Date('2026-12-26T12:05:00.000Z');

function product(overrides = {}) {
  return {
    id: 'product-1',
    name: 'Aliança Prata Lisa',
    slug: 'alianca-prata-lisa',
    sku: 'SKU-ADMIN-1',
    description: 'Aliança em prata.',
    price: 299.9,
    material: 'PRATA',
    occasion: ['CASAMENTO'],
    size: 18,
    stock: 10,
    weight: 4.5,
    engravingAvailable: true,
    active: true,
    media: [],
    createdAt,
    updatedAt,
    ...overrides,
  };
}

function cartItem(productData, quantity, overrides = {}) {
  return {
    id: `item-${productData.id}`,
    productId: productData.id,
    quantity,
    createdAt,
    product: productData,
    ...overrides,
  };
}

function cartWith(items) {
  return { id: 'cart-1', createdAt, updatedAt, items };
}

describe('public cart serializer', () => {
  test('CART-SERIAL-001: sem carrinho retorna objeto vazio', () => {
    expect(toPublicCart(null)).toEqual({});
    expect(toPublicCart(undefined)).toEqual({});
  });

  test('CART-SERIAL-002: carrinho vazio serializa zerados', () => {
    const result = toPublicCart(cartWith([]));

    expect(result).toEqual({
      id: 'cart-1',
      items: [],
      totalItems: 0,
      totalPrice: '0.00',
      createdAt,
      updatedAt,
    });
  });

  test('CART-SERIAL-003: unitários, subtotais e totais com 2 casas e precisão decimal', () => {
    const first = product({ id: 'p1', price: 19.99, stock: 10 });
    const second = product({ id: 'p2', price: 0.1, stock: 10 });
    const third = product({ id: 'p3', price: 0.2, stock: 10 });

    const result = toPublicCart(
      cartWith([cartItem(first, 3), cartItem(second, 1), cartItem(third, 1)]),
    );

    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toMatchObject({
      productId: 'p1',
      quantity: 3,
      unitPrice: '19.99',
      subtotal: '59.97',
      available: true,
    });
    expect(result.items[1]).toMatchObject({
      productId: 'p2',
      quantity: 1,
      unitPrice: '0.10',
      subtotal: '0.10',
      available: true,
    });
    expect(result.items[2]).toMatchObject({
      productId: 'p3',
      quantity: 1,
      unitPrice: '0.20',
      subtotal: '0.20',
      available: true,
    });
    expect(result.totalItems).toBe(5);
    expect(result.totalPrice).toBe('60.27');
  });

  test('CART-SERIAL-004: available segue active && stock >= quantity e totais incluem indisponíveis', () => {
    const items = [
      cartItem(product({ id: 'ok', stock: 5, active: true, price: 10 }), 5),
      cartItem(product({ id: 'low-stock', stock: 5, active: true, price: 20 }), 6),
      cartItem(product({ id: 'inactive', stock: 10, active: false, price: 5 }), 1),
      cartItem(product({ id: 'zero-stock', stock: 0, active: true, price: 10 }), 1),
    ];

    const result = toPublicCart(cartWith(items));

    expect(result.items.map((item) => item.available)).toEqual([true, false, false, false]);
    expect(result.totalItems).toBe(13);
    expect(result.totalPrice).toBe('185.00');
  });

  test('CART-SERIAL-005: produto usa shape de catálogo, sem sku/active, com decimais e mídias', () => {
    const media = [
      { id: 'm2', position: 2, imageUrl: 'https://example.com/2.jpg', createdAt },
      { id: 'm0', position: 0, imageUrl: 'https://example.com/0.jpg', createdAt },
    ];
    const itemProduct = product({ sku: 'SKU-SECRETO', active: false, media });

    const result = toPublicCart(cartWith([cartItem(itemProduct, 1)]));
    const publicProduct = result.items[0].product;

    expect(publicProduct).not.toHaveProperty('sku');
    expect(publicProduct).not.toHaveProperty('active');
    expect(publicProduct).toMatchObject({
      id: 'product-1',
      name: 'Aliança Prata Lisa',
      slug: 'alianca-prata-lisa',
      description: 'Aliança em prata.',
      price: '299.90',
      material: 'PRATA',
      occasion: ['CASAMENTO'],
      size: '18.00',
      stock: 10,
      weight: '4.50',
      engravingAvailable: true,
    });
    expect(publicProduct.media).toEqual(media);
  });
});
