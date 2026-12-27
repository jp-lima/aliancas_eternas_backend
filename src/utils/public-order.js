function formatDecimal(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
}

function serializeOrderItem(item) {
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
