import {
  MercadoPagoConfig,
  Payment,
  Preference,
  WebhookSignatureValidator,
} from 'mercadopago';
import { env } from '../../config/env.js';

let client;

function getClient() {
  if (!client) {
    client = new MercadoPagoConfig({
      accessToken: env.MERCADO_PAGO_ACCESS_TOKEN,
    });
  }

  return client;
}

function toPreferenceItem(item) {
  return {
    id: item.id ?? item.productId,
    title: item.title ?? item.productName,
    quantity: item.quantity,
    unit_price: Number(item.unit_price ?? item.unitPrice),
    currency_id: item.currency_id ?? 'BRL',
  };
}

export async function createPreference({ order, items, shippingPrice, payer }) {
  const preference = new Preference(getClient());
  const shippingValue = Number(shippingPrice);
  const preferenceItems = (items ?? []).map(toPreferenceItem);

  if (shippingValue > 0) {
    preferenceItems.push({
      id: 'shipping',
      title: 'Frete',
      quantity: 1,
      unit_price: shippingValue,
      currency_id: 'BRL',
    });
  }

  const body = {
    items: preferenceItems,
    payer: {
      email: payer?.email,
      name: payer?.name,
    },
    external_reference: order.id,
    notification_url: `${env.BACKEND_PUBLIC_URL}/webhooks/mercado-pago`,
    back_urls: {
      success: `${env.FRONTEND_URL}/checkout/sucesso`,
      failure: `${env.FRONTEND_URL}/checkout/falha`,
      pending: `${env.FRONTEND_URL}/checkout/pendente`,
    },
    auto_return: 'approved',
  };

  const result = await preference.create({ body });

  return {
    preferenceId: result.id,
    initPoint: result.init_point,
  };
}

export async function getPayment(paymentId) {
  const payment = new Payment(getClient());
  return payment.get({ id: paymentId });
}

export async function validateWebhookSignature({
  xSignature,
  xRequestId,
  dataId,
}) {
  try {
    WebhookSignatureValidator.validate({
      xSignature,
      xRequestId,
      dataId,
      secret: env.MERCADO_PAGO_WEBHOOK_SECRET,
    });
    return true;
  } catch {
    return false;
  }
}
