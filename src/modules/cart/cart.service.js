import { HttpError } from '../../lib/http-error.js';
import { prisma } from '../../lib/prisma.js';
import { cartInclude, toPublicCart } from '../../utils/public-cart.js';
import { selectionMatchesProductPair } from '../../utils/product-selection.js';

async function findCartById(tx, cartId) {
  return tx.cart.findUnique({
    where: { id: cartId },
    include: cartInclude,
  });
}

function selectionKey(productSizeIds) {
  return [...productSizeIds].sort().join('|');
}

function resolveSelectedSizes(product, input) {
  if (!product.pair) {
    if (!input.sizeId || input.femaleSizeId || input.maleSizeId) {
      throw new HttpError(400, 'Produto solitário exige uma medida UNICO');
    }

    const size = product.sizes.find((item) => item.id === input.sizeId);

    if (!size) {
      throw new HttpError(400, 'Medida não pertence ao produto');
    }

    if (size.type !== 'UNICO') {
      throw new HttpError(400, 'Produto solitário aceita apenas medida UNICO');
    }

    return [size];
  }

  if (input.sizeId || !input.femaleSizeId || !input.maleSizeId) {
    throw new HttpError(
      400,
      'Produto par exige uma medida FEMININO e uma medida MASCULINO',
    );
  }

  const femaleSize = product.sizes.find((item) => item.id === input.femaleSizeId);
  const maleSize = product.sizes.find((item) => item.id === input.maleSizeId);

  if (!femaleSize || !maleSize) {
    throw new HttpError(400, 'Medida não pertence ao produto');
  }

  if (femaleSize.type !== 'FEMININO' || maleSize.type !== 'MASCULINO') {
    throw new HttpError(
      400,
      'Produto par exige uma medida FEMININO e uma medida MASCULINO',
    );
  }

  return [femaleSize, maleSize];
}

export async function getCart(userId) {
  const cart = await prisma.cart.findUnique({
    where: { userId },
    include: cartInclude,
  });

  return toPublicCart(cart);
}

export async function addCartItem(userId, input) {
  const { productId, quantity } = input;

  const cart = await prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: productId, active: true },
      include: { sizes: true },
    });

    if (!product) {
      throw new HttpError(404, 'Produto não encontrado');
    }

    const selectedSizes = resolveSelectedSizes(product, input);
    const selectedSizeIds = selectedSizes.map((size) => size.id);

    const userCart = await tx.cart.upsert({
      where: { userId },
      update: { updatedAt: new Date() },
      create: { userId },
    });

    const existingItems = await tx.cartItem.findMany({
      where: { cartId: userCart.id, productId },
      include: { sizes: { select: { productSizeId: true } } },
    });

    const key = selectionKey(selectedSizeIds);
    const existingItem = existingItems.find(
      (item) => selectionKey(item.sizes.map((size) => size.productSizeId)) === key,
    );

    const newQuantity = (existingItem?.quantity ?? 0) + quantity;

    if (selectedSizes.some((size) => size.stock < newQuantity)) {
      throw new HttpError(409, 'Estoque insuficiente');
    }

    if (existingItem) {
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: newQuantity },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId: userCart.id,
          productId,
          quantity: newQuantity,
          sizes: {
            create: selectedSizeIds.map((productSizeId) => ({ productSizeId })),
          },
        },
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

export async function updateCartItem(userId, itemId, quantity) {
  const cart = await prisma.$transaction(async (tx) => {
    const userCart = await tx.cart.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!userCart) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    const item = await tx.cartItem.findFirst({
      where: { id: itemId, cartId: userCart.id },
      include: {
        product: { select: { active: true, pair: true } },
        sizes: { include: { productSize: true } },
      },
    });

    if (!item) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    if (!item.product.active) {
      throw new HttpError(404, 'Produto não encontrado');
    }

    const selectedSizes = item.sizes.map((link) => link.productSize);

    if (!selectionMatchesProductPair(item.product.pair, selectedSizes)) {
      throw new HttpError(409, 'Produto indisponível');
    }

    if (selectedSizes.some((size) => size.stock < quantity)) {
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

export async function removeCartItem(userId, itemId) {
  await prisma.$transaction(async (tx) => {
    const userCart = await tx.cart.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!userCart) {
      throw new HttpError(404, 'Item não encontrado no carrinho');
    }

    const result = await tx.cartItem.deleteMany({
      where: { id: itemId, cartId: userCart.id },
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
