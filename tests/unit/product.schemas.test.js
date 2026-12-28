import {
  createProductSchema,
  updateProductSchema,
} from '../../src/modules/products/product.schemas.js';

function baseProduct(overrides = {}) {
  return {
    name: 'Anel de Prata',
    description: 'Anel em prata.',
    price: '199.90',
    material: 'PRATA',
    occasion: ['CASAMENTO'],
    sizes: JSON.stringify([{ type: 'UNICO', size: 18, stock: 3 }]),
    ...overrides,
  };
}

describe('product schemas', () => {
  test('PRODUCT-SCHEMA-001: create aceita payload mínimo, aplica defaults e converte sizes', () => {
    const result = createProductSchema.safeParse(baseProduct());

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      pair: false,
      engravingAvailable: false,
      sizes: [{ type: 'UNICO', size: 18, stock: 3 }],
    });
    expect(result.data.sizes[0]).not.toHaveProperty('price');
  });

  test('PRODUCT-SCHEMA-002: sizes exige ao menos uma medida, JSON válido e sem duplicar type+size', () => {
    const invalidSizes = [
      undefined,
      '',
      '[]',
      'nao-json',
      '[{"type":"UNICO","size":16}]',
      '[{"type":"UNICO","size":16,"stock":1},{"type":"UNICO","size":"16.00","stock":2}]',
      '[{"type":"INVALIDO","size":16,"stock":1}]',
      '[{"type":"UNICO","size":0,"stock":1}]',
      '[{"type":"UNICO","size":16,"stock":-1}]',
      '[{"type":"UNICO","size":16,"stock":1.5}]',
    ];

    for (const sizes of invalidSizes) {
      const payload = baseProduct();
      if (sizes === undefined) {
        delete payload.sizes;
      } else {
        payload.sizes = sizes;
      }
      expect(createProductSchema.safeParse(payload).success).toBe(false);
    }
  });

  test('PRODUCT-SCHEMA-003: permite mesmo tamanho em tipos diferentes e normaliza size/stock string', () => {
    const result = createProductSchema.safeParse(
      baseProduct({
        pair: 'true',
        sizes: JSON.stringify([
          { type: 'FEMININO', size: '18.50', stock: '2' },
          { type: 'MASCULINO', size: 18.5, stock: 1 },
        ]),
      }),
    );

    expect(result.success).toBe(true);
    expect(result.data.pair).toBe(true);
    expect(result.data.sizes).toEqual([
      { type: 'FEMININO', size: 18.5, stock: 2 },
      { type: 'MASCULINO', size: 18.5, stock: 1 },
    ]);
  });

  test('PRODUCT-SCHEMA-004: pair e engravingAvailable aceitam apenas booleano estrito do multipart', () => {
    expect(createProductSchema.safeParse(baseProduct({ pair: 'true' })).success).toBe(true);
    expect(createProductSchema.safeParse(baseProduct({ pair: 'false' })).success).toBe(true);

    for (const value of ['sim', '1', 'TRUE', 1]) {
      expect(createProductSchema.safeParse(baseProduct({ pair: value })).success).toBe(false);
      expect(
        createProductSchema.safeParse(baseProduct({ engravingAvailable: value })).success,
      ).toBe(false);
    }
  });

  test('PRODUCT-SCHEMA-005: update aceita sizes opcional e remove campos extras/antigos', () => {
    const withSizes = updateProductSchema.safeParse({
      sizes: JSON.stringify([{ type: 'UNICO', size: 20, stock: 5 }]),
      extra: true,
    });
    expect(withSizes.success).toBe(true);
    expect(withSizes.data.sizes).toEqual([{ type: 'UNICO', size: 20, stock: 5 }]);
    expect(withSizes.data).not.toHaveProperty('extra');

    expect(updateProductSchema.safeParse({ stock: 10 }).success).toBe(false);
    expect(updateProductSchema.safeParse({ size: 18 }).success).toBe(false);
    expect(updateProductSchema.safeParse({}).success).toBe(false);
  });
});
