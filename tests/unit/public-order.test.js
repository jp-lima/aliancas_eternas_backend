import { toAdminOrder, toPublicOrder } from '../../src/utils/public-order.js';

const createdAt = new Date('2026-12-27T12:00:00.000Z');
const updatedAt = new Date('2026-12-27T12:05:00.000Z');
const paidAt = new Date('2026-12-27T13:00:00.000Z');

function order(overrides = {}) {
  return {
    id: 'order-1',
    userId: 'user-1',
    status: 'PEDIDO',
    totalPrice: 319.9,
    shippingPrice: 20,
    paymentMethod: 'MERCADO_PAGO',
    paidAt: null,
    mercadoPagoPreferenceId: 'pref-123',
    mercadoPagoPaymentId: 'pay-123',
    address: 'Rua X',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '01001-000',
    complement: 'Apto 1',
    createdAt,
    updatedAt,
    items: [
      {
        id: 'item-1',
        productId: 'product-1',
        productName: 'Anel massa',
        unitPrice: 22,
        quantity: 2,
        materialChoice: 'PRATA_925',
        engraving: true,
        engravingMale: 'João',
        engravingFemale: 'Maria',
      },
    ],
    user: { id: 'user-1', name: 'Maria', email: 'maria@example.com' },
    ...overrides,
  };
}

describe('public order serializer', () => {
  test('ORDER-SERIAL-001: toPublicOrder serializa pedido e itens sem expor user', () => {
    const result = toPublicOrder(order({ totalPrice: 64, shippingPrice: 20 }));

    expect(result).toMatchObject({
      id: 'order-1',
      status: 'PEDIDO',
      totalPrice: '64.00',
      shippingPrice: '20.00',
      paymentMethod: 'MERCADO_PAGO',
      paidAt: null,
      address: 'Rua X',
      city: 'São Paulo',
      state: 'SP',
      zipCode: '01001-000',
      complement: 'Apto 1',
    });
    expect(new Date(result.createdAt).toISOString()).toBe(createdAt.toISOString());
    expect(new Date(result.updatedAt).toISOString()).toBe(updatedAt.toISOString());
    expect(result).not.toHaveProperty('user');
    expect(result).not.toHaveProperty('userId');
    expect(result.items).toEqual([
      {
        id: 'item-1',
        productId: 'product-1',
        productName: 'Anel massa',
        unitPrice: '22.00',
        quantity: 2,
        materialChoice: 'PRATA_925',
        engraving: true,
        engravingMale: 'João',
        engravingFemale: 'Maria',
      },
    ]);
  });

  test('ORDER-SERIAL-002: toAdminOrder inclui user e mantém shape/decimais', () => {
    const result = toAdminOrder(order());

    expect(result).toMatchObject({
      id: 'order-1',
      status: 'PEDIDO',
      totalPrice: '319.90',
      shippingPrice: '20.00',
      paymentMethod: 'MERCADO_PAGO',
    });
    expect(result.user).toEqual({
      id: 'user-1',
      name: 'Maria',
      email: 'maria@example.com',
    });
    expect(result.items[0]).toMatchObject({
      unitPrice: '22.00',
      quantity: 2,
      productName: 'Anel massa',
    });
  });

  test('ORDER-SERIAL-003: decimais com 2 casas, frete zero e paidAt em ISO', () => {
    const result = toPublicOrder(
      order({
        totalPrice: 0,
        shippingPrice: 0,
        status: 'PAGO',
        paidAt,
      }),
    );

    expect(result.totalPrice).toBe('0.00');
    expect(result.shippingPrice).toBe('0.00');
    expect(new Date(result.paidAt).toISOString()).toBe(paidAt.toISOString());
    expect(result.items[0].unitPrice).toBe('22.00');
  });

  test('ORDER-SERIAL-004: múltiplos itens são preservados na ordem recebida', () => {
    const result = toPublicOrder(
      order({
        items: [
          {
            id: 'item-1',
            productId: 'product-1',
            productName: 'A',
            unitPrice: 10.5,
            quantity: 1,
            materialChoice: null,
            engraving: false,
            engravingMale: null,
            engravingFemale: null,
          },
          {
            id: 'item-2',
            productId: 'product-2',
            productName: 'B',
            unitPrice: 5,
            quantity: 3,
            materialChoice: 'PRATA_950',
            engraving: false,
            engravingMale: null,
            engravingFemale: null,
          },
        ],
      }),
    );

    expect(result.items.map((item) => item.id)).toEqual(['item-1', 'item-2']);
    expect(result.items[0].unitPrice).toBe('10.50');
    expect(result.items[1].unitPrice).toBe('5.00');
    expect(result.items[1].quantity).toBe(3);
  });

  test('ORDER-SERIAL-005: expõe sizes do item ordenadas por tipo e tamanho', () => {
    const base = order();
    const result = toPublicOrder(
      order({
        items: [
          {
            ...base.items[0],
            sizes: [
              { type: 'MASCULINO', size: 18 },
              { type: 'FEMININO', size: 16 },
            ],
          },
        ],
      }),
    );

    expect(result.items[0].sizes).toEqual([
      { type: 'FEMININO', size: '16.00' },
      { type: 'MASCULINO', size: '18.00' },
    ]);
  });
});
