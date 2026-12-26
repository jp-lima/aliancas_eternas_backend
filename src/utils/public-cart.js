import { productInclude, toCatalogProduct } from './public-product.js';

export const cartInclude = {
  items: {
    orderBy: { createdAt: 'asc' },
    include: {
      product: {
        include: productInclude,
      },
    },
  },
};

function formatDecimal(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
}

function decimalToCents(value) {
  const [whole, fraction = '00'] = formatDecimal(value).split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}

function centsToDecimalString(cents) {
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

export function toPublicCart(cart) {
  if (!cart) return {};

  let totalCents = 0;
  let totalItems = 0;

  const items = (cart.items ?? []).map((item) => {
    const unitPriceCents = decimalToCents(item.product.price);
    const subtotalCents = unitPriceCents * item.quantity;
    totalCents += subtotalCents;
    totalItems += item.quantity;

    return {
      id: item.id,
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: centsToDecimalString(unitPriceCents),
      subtotal: centsToDecimalString(subtotalCents),
      available: Boolean(item.product.active) && item.product.stock >= item.quantity,
      createdAt: item.createdAt,
      product: toCatalogProduct(item.product),
    };
  });

  return {
    id: cart.id,
    items,
    totalItems,
    totalPrice: centsToDecimalString(totalCents),
    createdAt: cart.createdAt,
    updatedAt: cart.updatedAt,
  };
}
