import { randomUUID } from 'node:crypto';
import {
  adminListOrdersQuerySchema,
  checkoutSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  updateOrderStatusSchema,
} from '../../src/modules/orders/order.schemas.js';

const validCheckout = () => ({
  address: 'Rua das Flores, 123',
  city: 'São Paulo',
  state: 'SP',
  zipCode: '01001-000',
  complement: 'Apto 1',
  items: [{ cartItemId: randomUUID(), materialChoice: 'PRATA_925', engraving: false }],
});

describe('order schemas', () => {
  test('ORDER-SCHEMA-001: checkoutSchema aceita payload mínimo e remove chaves extras', () => {
    const body = {
      ...validCheckout(),
      totalPrice: 0,
      shippingPrice: 0,
      extra: true,
      items: [{ cartItemId: randomUUID(), price: 0, quantity: 99 }],
    };

    const result = checkoutSchema.safeParse(body);

    expect(result.success).toBe(true);
    expect(result.data.items[0].engraving).toBe(false);
    expect(result.data).not.toHaveProperty('totalPrice');
    expect(result.data).not.toHaveProperty('shippingPrice');
    expect(result.data).not.toHaveProperty('extra');
    expect(result.data.items[0]).not.toHaveProperty('price');
    expect(result.data.items[0]).not.toHaveProperty('quantity');
  });

  test('ORDER-SCHEMA-002: address respeita limites 1–200', () => {
    expect(checkoutSchema.safeParse({ ...validCheckout(), address: 'A' }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...validCheckout(), address: 'A'.repeat(200) }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...validCheckout(), address: '' }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...validCheckout(), address: 'A'.repeat(201) }).success).toBe(false);
  });

  test('ORDER-SCHEMA-003: city respeita 1–100 e state tem 2 letras', () => {
    expect(checkoutSchema.safeParse({ ...validCheckout(), city: 'S' }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...validCheckout(), city: 'C'.repeat(100) }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...validCheckout(), city: '' }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...validCheckout(), city: 'C'.repeat(101) }).success).toBe(false);

    expect(checkoutSchema.safeParse({ ...validCheckout(), state: 'SP' }).success).toBe(true);
    for (const state of ['S', 'SPX', '12', '']) {
      expect(checkoutSchema.safeParse({ ...validCheckout(), state }).success).toBe(false);
    }
  });

  test('ORDER-SCHEMA-004: zipCode aceita 00000-000 ou 00000000 e rejeita inválidos', () => {
    expect(checkoutSchema.safeParse({ ...validCheckout(), zipCode: '01001-000' }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...validCheckout(), zipCode: '01001000' }).success).toBe(true);

    for (const zipCode of ['0100', '01001-00', 'abcde-fgh', '']) {
      expect(checkoutSchema.safeParse({ ...validCheckout(), zipCode }).success).toBe(false);
    }
  });

  test('ORDER-SCHEMA-005: items exige mínimo 1 e cartItemId UUID', () => {
    expect(checkoutSchema.safeParse({ ...validCheckout(), items: [] }).success).toBe(false);
    const { items, ...withoutItems } = validCheckout();
    expect(checkoutSchema.safeParse(withoutItems).success).toBe(false);
    expect(
      checkoutSchema.safeParse({
        ...validCheckout(),
        items: [{ cartItemId: 'nao-uuid' }],
      }).success,
    ).toBe(false);
  });

  test('ORDER-SCHEMA-006: engraving true exige os dois textos e limite de 14 chars', () => {
    const baseItem = { cartItemId: randomUUID(), engraving: true };
    const valid = {
      ...baseItem,
      engravingMale: 'A'.repeat(14),
      engravingFemale: 'B'.repeat(14),
    };

    expect(
      checkoutSchema.safeParse({ ...validCheckout(), items: [valid] }).success,
    ).toBe(true);

    for (const item of [
      { ...baseItem, engravingFemale: 'Maria' },
      { ...baseItem, engravingMale: 'João' },
      { ...baseItem },
      { ...baseItem, engravingMale: 'A'.repeat(15), engravingFemale: 'Maria' },
      { ...baseItem, engravingMale: 'João', engravingFemale: 'B'.repeat(15) },
    ]) {
      expect(
        checkoutSchema.safeParse({ ...validCheckout(), items: [item] }).success,
      ).toBe(false);
    }
  });

  test('ORDER-SCHEMA-007: materialChoice é opcional e aceita apenas PRATA_925/PRATA_950', () => {
    const cartItemId = randomUUID();
    expect(
      checkoutSchema.safeParse({
        ...validCheckout(),
        items: [{ cartItemId }],
      }).success,
    ).toBe(true);

    for (const materialChoice of ['PRATA_925', 'PRATA_950']) {
      expect(
        checkoutSchema.safeParse({
          ...validCheckout(),
          items: [{ cartItemId, materialChoice }],
        }).success,
      ).toBe(true);
    }

    for (const materialChoice of ['PRATA', 'OURO', 'PRATA_950_EXTRA', '']) {
      expect(
        checkoutSchema.safeParse({
          ...validCheckout(),
          items: [{ cartItemId, materialChoice }],
        }).success,
      ).toBe(false);
    }
  });

  test('ORDER-SCHEMA-008: listOrdersQuerySchema aplica defaults, coage query e valida limites/enum', () => {
    const defaults = listOrdersQuerySchema.safeParse({});
    expect(defaults.success).toBe(true);
    expect(defaults.data).toMatchObject({ page: 1, limit: 20 });

    const valid = listOrdersQuerySchema.safeParse({
      page: '2',
      limit: '100',
      status: 'PAGO',
    });
    expect(valid.success).toBe(true);
    expect(valid.data).toMatchObject({ page: 2, limit: 100, status: 'PAGO' });

    for (const query of [
      { page: '0' },
      { limit: '0' },
      { limit: '101' },
      { status: 'INVALIDO' },
      { page: 'abc' },
    ]) {
      expect(listOrdersQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  test('ORDER-SCHEMA-009: adminListOrdersQuerySchema aceita filtros e rejeita inválidos', () => {
    const userId = randomUUID();
    const valid = adminListOrdersQuerySchema.safeParse({
      page: '2',
      limit: '10',
      status: 'REEMBOLSADO',
      userId,
      createdFrom: '2026-12-01',
      createdTo: '2026-12-31',
    });
    expect(valid.success).toBe(true);
    expect(valid.data).toMatchObject({
      page: 2,
      limit: 10,
      status: 'REEMBOLSADO',
      userId,
      createdFrom: '2026-12-01',
      createdTo: '2026-12-31',
    });

    for (const query of [
      { status: 'INVALIDO' },
      { userId: 'nao-uuid' },
      { createdFrom: 'data-invalida' },
      { createdTo: 'data-invalida' },
      { limit: '101' },
    ]) {
      expect(adminListOrdersQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  test('ORDER-SCHEMA-010: orderIdParamSchema valida UUID', () => {
    expect(orderIdParamSchema.safeParse({ id: randomUUID() }).success).toBe(true);
    for (const id of ['abc', '', null]) {
      expect(orderIdParamSchema.safeParse({ id }).success).toBe(false);
    }
  });

  test('ORDER-SCHEMA-011: updateOrderStatusSchema aceita todos os status e rejeita inválido', () => {
    for (const status of [
      'PEDIDO',
      'N_PAGO',
      'PAGO',
      'ENVIADO',
      'ENTREGUE',
      'CANCELADO',
      'REEMBOLSADO',
    ]) {
      expect(updateOrderStatusSchema.safeParse({ status }).success).toBe(true);
    }

    expect(updateOrderStatusSchema.safeParse({ status: 'INVALIDO' }).success).toBe(false);
    expect(updateOrderStatusSchema.safeParse({}).success).toBe(false);
  });
});
