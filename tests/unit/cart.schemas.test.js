import { randomUUID } from 'node:crypto';
import {
  addCartItemSchema,
  cartItemParamsSchema,
  updateCartItemSchema,
} from '../../src/modules/cart/cart.schemas.js';

const validProductId =() => randomUUID();

describe('cart schemas', () => {
  test('CART-SCHEMA-001: addCartItemSchema aceita payload válido e remove chaves extras', () => {
    const result = addCartItemSchema.safeParse({
      productId: validProductId(),
      quantity: 1,
      userId: 'outro-user',
      price: 0,
    });

    expect(result.success).toBe(true);
    expect(Object.keys(result.data).sort()).toEqual(['productId', 'quantity']);
    expect(result.data).not.toHaveProperty('userId');
    expect(result.data).not.toHaveProperty('price');
  });

  test('CART-SCHEMA-002: addCartItemSchema rejeita productId inválido ou ausente', () => {
    const invalid = [
      {},
      { productId: '', quantity: 1 },
      { productId: 'abc', quantity: 1 },
      { productId: 123, quantity: 1 },
      { productId: null, quantity: 1 },
      { productId: undefined, quantity: 1 },
    ];

    for (const input of invalid) {
      expect(addCartItemSchema.safeParse(input).success).toBe(false);
    }
  });

  test('CART-SCHEMA-003: addCartItemSchema valida quantity inteira >= 1', () => {
    for (const quantity of [1, 999999]) {
      expect(
        addCartItemSchema.safeParse({ productId: validProductId(), quantity }).success,
      ).toBe(true);
    }

    for (const quantity of [0, -1, 1.5, '1', null, undefined]) {
      expect(
        addCartItemSchema.safeParse({ productId: validProductId(), quantity }).success,
      ).toBe(false);
    }
  });

  test('CART-SCHEMA-004: updateCartItemSchema valida quantity inteira >= 1', () => {
    expect(updateCartItemSchema.safeParse({ quantity: 1 }).success).toBe(true);

    for (const quantity of [0, -5, 2.7, '2', null, undefined]) {
      expect(updateCartItemSchema.safeParse({ quantity }).success).toBe(false);
    }
  });

  test('CART-SCHEMA-005: cartItemParamsSchema valida itemId UUID', () => {
    expect(cartItemParamsSchema.safeParse({ itemId: validProductId() }).success).toBe(true);

    for (const itemId of ['abc', '', null]) {
      expect(cartItemParamsSchema.safeParse({ itemId }).success).toBe(false);
    }
  });

  test('CART-SCHEMA-006: addCartItemSchema aceita seleção opcional de medidas e valida UUIDs', () => {
    const productId = validProductId();
    const sizeId = validProductId();
    const femaleSizeId = validProductId();
    const maleSizeId = validProductId();

    expect(
      addCartItemSchema.safeParse({ productId, sizeId, quantity: 1 }).success,
    ).toBe(true);
    expect(
      addCartItemSchema.safeParse({
        productId,
        femaleSizeId,
        maleSizeId,
        quantity: 1,
      }).success,
    ).toBe(true);

    for (const invalid of [
      { productId, sizeId: 'abc', quantity: 1 },
      { productId, femaleSizeId: 'abc', maleSizeId, quantity: 1 },
      { productId, femaleSizeId, maleSizeId: 'abc', quantity: 1 },
    ]) {
      expect(addCartItemSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
