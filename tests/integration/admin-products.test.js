import request from 'supertest';
import { app } from '../../src/app.js';
import {
  cartAddItem,
  createProductFixture,
  createUserSession,
  ORIGIN,
  prisma,
} from './helpers/cart.js';
import { createOrderFixture } from './helpers/checkout.js';

async function createAdmin() {
  return createUserSession({
    email: 'admin@example.com',
    role: 'ADMIN',
    name: 'Admin',
  });
}

function baseProductFields(overrides = {}) {
  return {
    name: 'Anel Admin Teste',
    description: 'Produto criado via admin.',
    price: '199.90',
    material: 'PRATA',
    occasion: ['CASAMENTO'],
    sizes: [{ type: 'UNICO', size: 18, stock: 3 }],
    ...overrides,
  };
}

async function postProduct(accessToken, fields) {
  let req = request(app)
    .post('/admin/products')
    .set('Origin', ORIGIN)
    .set('Cookie', `access_token=${accessToken}`);

  for (const [key, value] of Object.entries(fields)) {
    if (key === 'sizes') {
      req = req.field('sizes', JSON.stringify(value));
    } else if (Array.isArray(value)) {
      for (const item of value) req = req.field(key, item);
    } else {
      req = req.field(key, String(value));
    }
  }

  return req;
}

async function patchProduct(accessToken, id, fields) {
  let req = request(app)
    .patch(`/admin/products/${id}`)
    .set('Origin', ORIGIN)
    .set('Cookie', `access_token=${accessToken}`);

  for (const [key, value] of Object.entries(fields)) {
    if (key === 'sizes') {
      req = req.field('sizes', JSON.stringify(value));
    } else if (Array.isArray(value)) {
      for (const item of value) req = req.field(key, item);
    } else {
      req = req.field(key, String(value));
    }
  }

  return req;
}

describe('Admin products — medidas, par e sincronização', () => {
  test('PRODUCT-ADMIN-001: cria produto solitário com sizes e retorna pair/sizes', async () => {
    const admin = await createAdmin();

    const res = await postProduct(admin.accessToken, baseProductFields());

    expect(res.status).toBe(201);
    expect(res.body.product).toMatchObject({
      name: 'Anel Admin Teste',
      pair: false,
      sizes: [{ type: 'UNICO', size: '18.00', stock: 3 }],
    });
    expect(res.body.product).not.toHaveProperty('size');
    expect(res.body.product).not.toHaveProperty('stock');
    expect(res.body.product).not.toHaveProperty('weight');
    expect(res.body.product.sizes[0].id).toEqual(expect.any(String));
    expect(await prisma.productSize.count()).toBe(1);
  });

  test('PRODUCT-ADMIN-002: valida composição de sizes conforme pair', async () => {
    const admin = await createAdmin();
    const pairSizes = [
      { type: 'FEMININO', size: 16, stock: 2 },
      { type: 'MASCULINO', size: 18, stock: 1 },
    ];

    const validPair = await postProduct(
      admin.accessToken,
      baseProductFields({ name: 'Par Admin', pair: 'true', sizes: pairSizes }),
    );
    expect(validPair.status).toBe(201);
    expect(validPair.body.product).toMatchObject({
      pair: true,
      sizes: [
        { type: 'FEMININO', size: '16.00', stock: 2 },
        { type: 'MASCULINO', size: '18.00', stock: 1 },
      ],
    });

    const invalidBodies = [
      baseProductFields({
        pair: 'true',
        sizes: [{ type: 'FEMININO', size: 16, stock: 2 }],
      }),
      baseProductFields({
        pair: 'true',
        sizes: [
          { type: 'FEMININO', size: 16, stock: 2 },
          { type: 'MASCULINO', size: 18, stock: 1 },
          { type: 'UNICO', size: 20, stock: 1 },
        ],
      }),
      baseProductFields({
        pair: 'false',
        sizes: [{ type: 'FEMININO', size: 16, stock: 2 }],
      }),
    ];

    for (const fields of invalidBodies) {
      const res = await postProduct(admin.accessToken, fields);
      expect(res.status).toBe(400);
    }
  });

  test('PRODUCT-ADMIN-003: PATCH sincroniza sizes por type+size preservando ids', async () => {
    const admin = await createAdmin();
    const product = await createProductFixture({
      sizes: [
        { type: 'UNICO', size: 16, stock: 2 },
        { type: 'UNICO', size: 18, stock: 4 },
      ],
    });
    const size16 = product.sizes.find((size) => Number(size.size) === 16);
    const size18 = product.sizes.find((size) => Number(size.size) === 18);

    const res = await patchProduct(admin.accessToken, product.id, {
      sizes: [
        { type: 'UNICO', size: 16, stock: 10 },
        { type: 'UNICO', size: 20, stock: 1 },
      ],
    });

    expect(res.status).toBe(200);
    expect(res.body.product.sizes).toHaveLength(2);
    expect(res.body.product.sizes.find((size) => size.size === '16.00')).toMatchObject({
      id: size16.id,
      stock: 10,
    });
    expect(res.body.product.sizes.find((size) => size.size === '18.00')).toBeUndefined();
    expect(res.body.product.sizes.find((size) => size.size === '20.00')).toMatchObject({
      type: 'UNICO',
      stock: 1,
    });
    expect(
      await prisma.productSize.findUnique({ where: { id: size18.id } }),
    ).toBeNull();

    const keepSizes = await patchProduct(admin.accessToken, product.id, {
      engravingAvailable: 'true',
    });
    expect(keepSizes.status).toBe(200);
    expect(keepSizes.body.product.sizes).toHaveLength(2);
  });

  test('PRODUCT-ADMIN-004: remover medida vinculada a pedido retorna 409', async () => {
    const admin = await createAdmin();
    const user = await createUserSession();
    const product = await createProductFixture({
      sizes: [{ type: 'UNICO', size: 18, stock: 3 }],
    });
    const size = product.sizes[0];

    await createOrderFixture({
      userId: user.user.id,
      items: [
        {
          productId: product.id,
          productName: product.name,
          unitPrice: 10,
          quantity: 1,
          sizes: [
            { productSizeId: size.id, type: 'UNICO', size: size.size },
          ],
        },
      ],
    });

    const res = await patchProduct(admin.accessToken, product.id, {
      sizes: [{ type: 'UNICO', size: 20, stock: 1 }],
    });

    expect(res.status).toBe(409);
    const sizes = await prisma.productSize.findMany({
      where: { productId: product.id },
    });
    expect(sizes).toHaveLength(1);
    expect(sizes[0].id).toBe(size.id);
  });

  test('PRODUCT-ADMIN-005: remover medida usada no carrinho remove a linha do carrinho', async () => {
    const admin = await createAdmin();
    const user = await createUserSession();
    const product = await createProductFixture({
      sizes: [
        { type: 'UNICO', size: 16, stock: 5 },
        { type: 'UNICO', size: 18, stock: 5 },
      ],
    });
    const size16 = product.sizes.find((size) => Number(size.size) === 16);
    const size18 = product.sizes.find((size) => Number(size.size) === 18);

    const add = await cartAddItem(user.accessToken, {
      productId: product.id,
      sizeId: size18.id,
      quantity: 2,
    });
    expect(add.status).toBe(200);

    const res = await patchProduct(admin.accessToken, product.id, {
      sizes: [{ type: 'UNICO', size: 16, stock: 5 }],
    });

    expect(res.status).toBe(200);
    expect(res.body.product.sizes.map((size) => size.id)).toEqual([size16.id]);
    expect(await prisma.cartItem.count()).toBe(0);
  });
});
