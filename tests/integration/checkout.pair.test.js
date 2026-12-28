import { beforeEach, vi } from 'vitest';
import {
  cartAddProduct,
  createProductFixture,
  createUserSession,
  prisma,
} from './helpers/cart.js';
import {
  adminOrderStatusRequest,
  checkoutBody,
  checkoutRequest,
  createOrderFixture,
} from './helpers/checkout.js';
import {
  mercadoPagoMock,
  resetMercadoPagoMock,
} from './helpers/mercado-pago-fake.js';

vi.mock('../../src/modules/orders/mercado-pago.service.js', async () => {
  const fake = await import('./helpers/mercado-pago-fake.js');
  return fake;
});

beforeEach(() => {
  resetMercadoPagoMock();
});

function findSize(product, type) {
  return product.sizes.find((size) => size.type === type);
}

async function sizeStock(productSizeId) {
  return prisma.productSize
    .findUnique({ where: { id: productSizeId } })
    .then((size) => size.stock);
}

describe('Checkout e pedidos com produto par', () => {
  test('CHECKOUT-PAIR-001: debita as duas medidas e cria OrderItemSize com snapshot', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({
      name: 'Par de Alianças',
      price: 100,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 16, stock: 5 },
        { type: 'MASCULINO', size: 18, stock: 3 },
      ],
    });
    const female = findSize(product, 'FEMININO');
    const male = findSize(product, 'MASCULINO');

    const add = await cartAddProduct(accessToken, product, 2);
    expect(add.status).toBe(200);
    const cartItem = add.body.cart.items[0];
    expect(cartItem.sizes).toHaveLength(2);

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItem.id], {
        items: [
          {
            cartItemId: cartItem.id,
            materialChoice: 'PRATA_925',
            engraving: false,
          },
        ],
      }),
    );

    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({
      totalPrice: '200.00',
      shippingPrice: '0.00',
      items: [
        {
          productId: product.id,
          unitPrice: '100.00',
          quantity: 2,
          sizes: [
            { type: 'FEMININO', size: '16.00' },
            { type: 'MASCULINO', size: '18.00' },
          ],
        },
      ],
    });
    expect(await sizeStock(female.id)).toBe(3);
    expect(await sizeStock(male.id)).toBe(1);
    expect(await prisma.cart.count()).toBe(0);
    expect(mercadoPagoMock.createPreference).toHaveBeenCalledTimes(1);
  });

  test('CHECKOUT-PAIR-002: estoque insuficiente em uma das medidas retorna 409 sem pedido', async () => {
    const { accessToken } = await createUserSession();
    const product = await createProductFixture({
      price: 100,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 16, stock: 5 },
        { type: 'MASCULINO', size: 18, stock: 2 },
      ],
    });
    const female = findSize(product, 'FEMININO');
    const male = findSize(product, 'MASCULINO');

    const add = await cartAddProduct(accessToken, product, 1);
    const cartItemId = add.body.cart.items[0].id;

    await prisma.productSize.update({
      where: { id: male.id },
      data: { stock: 0 },
    });

    const res = await checkoutRequest(
      accessToken,
      checkoutBody([cartItemId]),
    );

    expect(res.status).toBe(409);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);
    expect(await sizeStock(female.id)).toBe(5);
    expect(await sizeStock(male.id)).toBe(0);
    expect(await prisma.cartItem.count()).toBe(1);
  });

  test('ADMIN-ORDER-STATUS-PAIR-001: cancelar par devolve estoque das duas medidas', async () => {
    const admin = await createUserSession({
      email: 'admin@example.com',
      role: 'ADMIN',
      name: 'Admin',
    });
    const user = await createUserSession();
    const product = await createProductFixture({
      price: 100,
      pair: true,
      sizes: [
        { type: 'FEMININO', size: 16, stock: 3 },
        { type: 'MASCULINO', size: 18, stock: 1 },
      ],
    });
    const female = findSize(product, 'FEMININO');
    const male = findSize(product, 'MASCULINO');

    const order = await createOrderFixture({
      userId: user.user.id,
      status: 'PEDIDO',
      items: [
        {
          productId: product.id,
          productName: product.name,
          unitPrice: 100,
          quantity: 2,
          sizes: [
            { productSizeId: female.id, type: 'FEMININO', size: female.size },
            { productSizeId: male.id, type: 'MASCULINO', size: male.size },
          ],
        },
      ],
    });

    const res = await adminOrderStatusRequest(admin.accessToken, order.id, {
      status: 'CANCELADO',
    });

    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({
      status: 'CANCELADO',
      items: [
        {
          quantity: 2,
          sizes: [
            { type: 'FEMININO', size: '16.00' },
            { type: 'MASCULINO', size: '18.00' },
          ],
        },
      ],
    });
    expect(await sizeStock(female.id)).toBe(5);
    expect(await sizeStock(male.id)).toBe(3);
  });
});
