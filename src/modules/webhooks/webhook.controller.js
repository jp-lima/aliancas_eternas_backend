import { prisma } from '../../lib/prisma.js';
import {
  getPayment,
  validateWebhookSignature,
} from '../orders/mercado-pago.service.js';
import { changeOrderStatus } from '../orders/order.service.js';

const PAYMENT_STATUS_TRANSITIONS = {
  approved: {
    status: 'PAGO',
    allowedFrom: ['PEDIDO', 'N_PAGO'],
  },
  cancelled: {
    status: 'CANCELADO',
    allowedFrom: ['PEDIDO', 'N_PAGO'],
  },
  refunded: {
    status: 'REEMBOLSADO',
    allowedFrom: ['PAGO', 'ENVIADO', 'ENTREGUE'],
  },
  charged_back: {
    status: 'REEMBOLSADO',
    allowedFrom: ['PAGO', 'ENVIADO', 'ENTREGUE'],
  },
};

export async function handleMercadoPagoWebhook(req, res) {
  const xSignature = req.get('x-signature');
  const xRequestId = req.get('x-request-id');
  const dataId = req.query['data.id'] ?? req.body?.data?.id;
  const type = req.query.type ?? req.body?.type;

  console.log('[webhook:mercado-pago] requisição recebida', {
    at: new Date().toISOString(),
    method: req.method,
    url: req.originalUrl,
    ip: req.ip,
    query: req.query,
    headers: req.headers,
    body: req.body,
  });

  const legacyIpnTopic = req.query.topic ?? req.body?.topic;

  if (!type && legacyIpnTopic) {
    console.log('[webhook:mercado-pago] IPN legado ignorado', {
      at: new Date().toISOString(),
      topic: legacyIpnTopic,
      id: req.query.id ?? req.body?.resource,
    });
    return res.status(200).json({ received: true });
  }

  const signatureValid = await validateWebhookSignature({
    xSignature,
    xRequestId,
    dataId,
  });

  if (!signatureValid) {
    console.log('[webhook:mercado-pago] assinatura inválida', {
      at: new Date().toISOString(),
      xSignature,
      xRequestId,
      dataId,
    });
    return res.status(401).json({ error: 'Não autorizado' });
  }

  if (type !== 'payment') {
    return res.status(200).json({ received: true });
  }

  if (!dataId) {
    return res.status(200).json({ received: true });
  }

  let payment;

  try {
    payment = await getPayment(dataId);
  } catch (err) {
    console.error('Erro ao consultar pagamento no Mercado Pago:', err);
    return res.status(500).json({ error: 'Erro ao consultar pagamento' });
  }

  const orderId = payment?.external_reference;

  if (!orderId) {
    return res.status(200).json({ received: true });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true },
  });

  if (!order) {
    return res.status(200).json({ received: true });
  }

  if (payment.id !== undefined && payment.id !== null) {
    await prisma.order.update({
      where: { id: order.id },
      data: { mercadoPagoPaymentId: String(payment.id) },
    });
  }

  const transition = PAYMENT_STATUS_TRANSITIONS[payment.status];

  if (transition) {
    const paymentData =
      transition.status === 'PAGO'
        ? {
            paymentId: payment.id,
            paidAt: payment.date_approved,
            paymentMethod: payment.payment_method_id,
          }
        : { paymentId: payment.id };

    await changeOrderStatus(order.id, transition.status, {
      allowedFrom: transition.allowedFrom,
      paymentData,
    });
  }

  return res.status(200).json({ received: true });
}
