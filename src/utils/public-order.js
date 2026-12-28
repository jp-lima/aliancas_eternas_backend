import { sortSizesForDisplay } from './product-selection.js';

function formatDecimal(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
}

function serializeSizes(sizes) {
  return sortSizesForDisplay(sizes).map((size) => ({
    type: size.type,
    size: formatDecimal(size.size),
  }));
}

function serializeOrderItem(item) {
  const hasSizes = Array.isArray(item.sizes) && item.sizes.length > 0;

  return {
    id: item.id,
    productId: item.productId,
    productName: item.productName,
    unitPrice: formatDecimal(item.unitPrice),
    quantity: item.quantity,
    materialChoice: item.materialChoice ?? null,
    engraving: Boolean(item.engraving),
    engravingMale: item.engravingMale ?? null,
    engravingFemale: item.engravingFemale ?? null,
    ...(hasSizes ? { sizes: serializeSizes(item.sizes) } : {}),
  };
}

export function toPublicOrder(order) {
  return {
    id: order.id,
    status: order.status,
    totalPrice: formatDecimal(order.totalPrice),
    shippingPrice: formatDecimal(order.shippingPrice),
    paymentMethod: order.paymentMethod,
    paidAt: order.paidAt ?? null,
    address: order.address,
    city: order.city,
    state: order.state,
    zipCode: order.zipCode,
    complement: order.complement ?? null,
    items: (order.items ?? []).map(serializeOrderItem),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export function toAdminOrder(order) {
  const serialized = toPublicOrder(order);

  return {
    ...serialized,
    mercadoPagoPreferenceId: order.mercadoPagoPreferenceId ?? null,
    mercadoPagoPaymentId: order.mercadoPagoPaymentId ?? null,
    ...(order.user
      ? {
          user: {
            id: order.user.id,
            name: order.user.name,
            email: order.user.email,
          },
        }
      : {}),
  };
}
