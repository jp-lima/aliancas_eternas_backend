import { randomUUID } from 'node:crypto';
import { HttpError } from '../../lib/http-error.js';
import { prisma } from '../../lib/prisma.js';
import { ORDER_STATUSES } from './order.schemas.js';
import { createPreference } from './mercado-pago.service.js';
import {
  selectionMatchesProductPair,
  sortSizesForDisplay,
} from '../../utils/product-selection.js';

const RESERVED_STATUSES = new Set(['PEDIDO', 'PAGO', 'ENVIADO', 'ENTREGUE']);
const RELEASED_STATUSES = new Set(['N_PAGO', 'CANCELADO', 'REEMBOLSADO']);
const ORDER_STATUS_SET = new Set(ORDER_STATUSES);

const orderItemsInclude = { items: { include: { sizes: true } } };
const adminOrderInclude = {
  items: { include: { sizes: true } },
  user: { select: { id: true, name: true, email: true } },
};

function formatDecimal(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
}

function decimalToCents(value) {
  const formatted = formatDecimal(value);
  const negative = formatted.startsWith('-');
  const [whole, fraction = '00'] = formatted.replace('-', '').split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
  return negative ? -cents : cents;
}

function centsToDecimalString(cents) {
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

function aggregateSizeQuantities(items) {
  const quantities = new Map();

  for (const item of items) {
    for (const size of item.sizes ?? []) {
      quantities.set(
        size.productSizeId,
        (quantities.get(size.productSizeId) ?? 0) + item.quantity,
      );
    }
  }

  return quantities;
}

function isReservedStatus(status) {
  return RESERVED_STATUSES.has(status);
}

function isReleasedStatus(status) {
  return RELEASED_STATUSES.has(status);
}

function parseDateStart(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

function parseDateEnd(value) {
  return new Date(`${value}T23:59:59.999Z`);
}

export async function calculateShipping() {
  return '0.00';
}

export async function createCheckout(userId, input) {
  const [user, cart] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    }),
    prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: true,
            sizes: { include: { productSize: true } },
          },
        },
      },
    }),
  ]);

  if (!user) {
    throw new HttpError(401, 'Não autorizado');
  }

  if (!cart || cart.items.length === 0) {
    throw new HttpError(400, 'Carrinho vazio');
  }

  const checkoutItems = input.items;
  const requestedCartItemIds = checkoutItems.map((item) => item.cartItemId);
  const cartItemIds = new Set(cart.items.map((item) => item.id));

  if (
    new Set(requestedCartItemIds).size !== requestedCartItemIds.length ||
    requestedCartItemIds.length !== cart.items.length ||
    requestedCartItemIds.some((cartItemId) => !cartItemIds.has(cartItemId))
  ) {
    throw new HttpError(400, 'Itens do checkout não correspondem ao carrinho');
  }

  const customizationByCartItem = new Map(
    checkoutItems.map((item) => [item.cartItemId, item]),
  );

  const orderItemsData = cart.items.map((cartItem) => {
    const product = cartItem.product;

    if (!product || !product.active) {
      throw new HttpError(409, 'Produto indisponível');
    }

    const selectedSizes = sortSizesForDisplay(
      (cartItem.sizes ?? [])
        .map((link) => link.productSize)
        .filter(Boolean),
    );

    if (!selectionMatchesProductPair(product.pair, selectedSizes)) {
      throw new HttpError(409, 'Produto indisponível');
    }

    if (selectedSizes.some((size) => size.stock < cartItem.quantity)) {
      throw new HttpError(409, 'Estoque insuficiente');
    }

    const customization = customizationByCartItem.get(cartItem.id);
    const engraving = Boolean(customization.engraving);

    return {
      productId: product.id,
      productName: product.name,
      unitPrice: formatDecimal(product.price),
      quantity: cartItem.quantity,
      materialChoice: customization.materialChoice ?? null,
      engraving,
      engravingMale: engraving ? (customization.engravingMale ?? null) : null,
      engravingFemale: engraving ? (customization.engravingFemale ?? null) : null,
      sizes: selectedSizes.map((size) => ({
        productSizeId: size.id,
        type: size.type,
        size: formatDecimal(size.size),
      })),
    };
  });

  const shippingPrice = await calculateShipping(input);
  const productsTotalCents = orderItemsData.reduce(
    (total, item) => total + decimalToCents(item.unitPrice) * item.quantity,
    0,
  );
  const totalPrice = centsToDecimalString(
    productsTotalCents + decimalToCents(shippingPrice),
  );

  const orderId = randomUUID();

  const preferenceItems = orderItemsData.map((item) => ({
    id: item.productId,
    title: item.productName,
    quantity: item.quantity,
    unit_price: Number(item.unitPrice),
    currency_id: 'BRL',
  }));

  let preference;
  try {
    preference = await createPreference({
      order: { id: orderId },
      items: preferenceItems,
      shippingPrice,
      payer: { email: user.email, name: user.name },
    });
  } catch {
    throw new HttpError(502, 'Não foi possível gerar o pagamento');
  }

  if (!preference?.preferenceId || !preference?.initPoint) {
    throw new HttpError(502, 'Não foi possível gerar o pagamento');
  }

  const order = await prisma.$transaction(async (tx) => {
    for (const item of orderItemsData) {
      const product = await tx.product.findUnique({
        where: { id: item.productId },
        select: { active: true },
      });

      if (!product || !product.active) {
        throw new HttpError(409, 'Produto indisponível');
      }

      for (const size of item.sizes) {
        const reservation = await tx.productSize.updateMany({
          where: {
            id: size.productSizeId,
            stock: { gte: item.quantity },
          },
          data: { stock: { decrement: item.quantity } },
        });

        if (reservation.count !== 1) {
          throw new HttpError(409, 'Estoque insuficiente');
        }
      }
    }

    const itemsCreate = orderItemsData.map(({ sizes, ...item }) => ({
      ...item,
      sizes: { create: sizes },
    }));

    const createdOrder = await tx.order.create({
      data: {
        id: orderId,
        userId,
        totalPrice,
        shippingPrice,
        status: 'PEDIDO',
        paymentMethod: 'MERCADO_PAGO',
        address: input.address,
        city: input.city,
        state: input.state,
        zipCode: input.zipCode,
        complement: input.complement ?? null,
        mercadoPagoPreferenceId: preference.preferenceId,
        items: { create: itemsCreate },
      },
      include: orderItemsInclude,
    });

    await tx.cart.delete({ where: { userId } });

    return createdOrder;
  });

  return { order, initPoint: preference.initPoint };
}

export async function listUserOrders(userId, { page = 1, limit = 20, status } = {}) {
  const where = {
    userId,
    ...(status ? { status } : {}),
  };

  const [orders, total] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      include: orderItemsInclude,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    data: orders,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getUserOrder(userId, orderId) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    include: orderItemsInclude,
  });

  if (!order) {
    throw new HttpError(404, 'Pedido não encontrado');
  }

  return order;
}

export async function listAdminOrders({
  page = 1,
  limit = 20,
  status,
  userId,
  createdFrom,
  createdTo,
} = {}) {
  const where = {
    ...(status ? { status } : {}),
    ...(userId ? { userId } : {}),
    ...(createdFrom || createdTo
      ? {
          createdAt: {
            ...(createdFrom ? { gte: parseDateStart(createdFrom) } : {}),
            ...(createdTo ? { lte: parseDateEnd(createdTo) } : {}),
          },
        }
      : {}),
  };

  const [orders, total] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      include: adminOrderInclude,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    data: orders,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminOrder(orderId) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: adminOrderInclude,
  });

  if (!order) {
    throw new HttpError(404, 'Pedido não encontrado');
  }

  return order;
}

export async function changeOrderStatus(
  orderId,
  toStatus,
  { allowedFrom, paymentData } = {},
) {
  if (!ORDER_STATUS_SET.has(toStatus)) {
    throw new HttpError(400, 'Transição de status inválida');
  }

  return prisma.$transaction(async (tx) => {
    const current = await tx.order.findUnique({
      where: { id: orderId },
      include: orderItemsInclude,
    });

    if (!current) {
      throw new HttpError(404, 'Pedido não encontrado');
    }

    const sameStatus = current.status === toStatus;

    if (!sameStatus && Array.isArray(allowedFrom) && !allowedFrom.includes(current.status)) {
      return tx.order.findUnique({
        where: { id: orderId },
        include: adminOrderInclude,
      });
    }

    const updateData = { status: toStatus };

    if (paymentData) {
      if (paymentData.paymentId !== undefined && paymentData.paymentId !== null) {
        updateData.mercadoPagoPaymentId = String(paymentData.paymentId);
      }

      if (paymentData.paymentMethod) {
        updateData.paymentMethod = String(paymentData.paymentMethod);
      }

      if (paymentData.paidAt && !current.paidAt) {
        const parsedPaidAt =
          paymentData.paidAt instanceof Date
            ? paymentData.paidAt
            : new Date(paymentData.paidAt);

        if (!Number.isNaN(parsedPaidAt.getTime())) {
          updateData.paidAt = parsedPaidAt;
        }
      }
    }

    const updated = await tx.order.updateMany({
      where: { id: orderId, status: current.status },
      data: updateData,
    });

    if (updated.count === 0) {
      return tx.order.findUnique({
        where: { id: orderId },
        include: adminOrderInclude,
      });
    }

    if (!sameStatus) {
      const fromReserved = isReservedStatus(current.status);
      const toReserved = isReservedStatus(toStatus);
      const fromReleased = isReleasedStatus(current.status);
      const toReleased = isReleasedStatus(toStatus);

      const quantities = aggregateSizeQuantities(current.items);

      if (fromReserved && toReleased) {
        for (const [productSizeId, quantity] of quantities) {
          await tx.productSize.update({
            where: { id: productSizeId },
            data: { stock: { increment: quantity } },
          });
        }
      } else if (fromReleased && toReserved) {
        for (const [productSizeId, quantity] of quantities) {
          await tx.productSize.update({
            where: { id: productSizeId },
            data: { stock: { decrement: quantity } },
          });
        }
      }
    }

    return tx.order.findUnique({
      where: { id: orderId },
      include: adminOrderInclude,
    });
  });
}
