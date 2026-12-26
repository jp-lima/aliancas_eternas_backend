import { HttpError } from '../../lib/http-error.js';
import { prisma } from '../../lib/prisma.js';
import { cartInclude, toPublicCart } from '../../utils/public-cart.js';

async function findCartById(tx, cartId) {
  return tx.cart.findUnique({
    where: { id: cartId },
    include: cartInclude,
  });
}

export async function getCart(userId) {
  const cart = await prisma.cart.findUnique({
    where: { userId },
    include: cartInclude,
  });

  return toPublicCart(cart);
}

export async function addCartItem(userId, { productId, quantity }) {
  const cart = await prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: productId, active: true },
      select: { id: true, stock: true },
    });

    if (!product) {
      throw new HttpError(404, 'Produto não encontrado');
    }

    const userCart = await tx.cart.upsert({
      where: { userId },
      update: { updatedAt: new Date() },
      create: { userId },
    });

    const existingItem = await tx.cartItem.findUnique({
      where: {
        cartId_productId: { cartId: userCart.id, productId },
      },
    });

    const newQuantity = (existingItem?.quantity ?? 0) + quantity;

    if (newQuantity > product.stock) {
      throw new HttpError(409, 'Estoque insuficiente');
    }

    if (existingItem) {
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: newQuantity },
      });
    } else {
      await tx.cartItem.create({
        data: { cartId: userCart.id, productId, quantity: newQuantity },
      });
    }

    await tx.cart.update({
      where: { id: userCart.id },
      data: { updatedAt: new Date() },
    });

    return findCartById(tx, userCart.id);
  });

  return toPublicCart(cart);
}

export async function updateCartItem(userId, productId, quantity) {
  const cart = await prisma.$transaction(async (tx) => {
    const userCart = await tx.cart.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!userCart) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    const item = await tx.cartItem.findUnique({
      where: {
        cartId_productId: { cartId: userCart.id, productId },
      },
      include: {
        product: { select: { active: true, stock: true } },
      },
    });

    if (!item) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    if (!item.product.active) {
      throw new HttpError(404, 'Produto não encontrado');
    }

    if (quantity > item.product.stock) {
      throw new HttpError(409, 'Estoque insuficiente');
    }

    await tx.cartItem.update({
      where: { id: item.id },
      data: { quantity },
    });

    await tx.cart.update({
      where: { id: userCart.id },
      data: { updatedAt: new Date() },
    });

    return findCartById(tx, userCart.id);
  });

  return toPublicCart(cart);
}

export async function removeCartItem(userId, productId) {
  await prisma.$transaction(async (tx) => {
    const userCart = await tx.cart.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!userCart) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    const result = await tx.cartItem.deleteMany({
      where: { cartId: userCart.id, productId },
    });

    if (result.count === 0) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    await tx.cart.update({
      where: { id: userCart.id },
      data: { updatedAt: new Date() },
    });
  });
}

export async function clearCart(userId) {
  const cart = await prisma.cart.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!cart) {
    throw new HttpError(404, 'Carrinho não encontrado');
  }

  try {
    await prisma.cart.delete({ where: { id: cart.id } });
  } catch (err) {
    if (err?.code === 'P2025') {
      throw new HttpError(404, 'Carrinho não encontrado');
    }
    throw err;
  }
}
