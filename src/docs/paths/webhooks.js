import { errorResponse, jsonResponse, ref } from '../helpers.js';

export const webhookPaths = {
  '/webhooks/mercado-pago': {
    post: {
      tags: ['Webhooks'],
      summary: 'Recebe notificações do Mercado Pago',
      description:
        'Rota pública (sem autenticação, sem verificação de Origin e sem exigir JSON). ' +
        'Valida a assinatura `x-signature` usando `MERCADO_PAGO_WEBHOOK_SECRET`; assinatura inválida retorna `401`. ' +
        'Ignora tipos diferentes de `payment`. Consulta o pagamento real na API do Mercado Pago (nunca confia no status do corpo) e aplica as transições: ' +
        '`approved` → `PAGO` (de `PEDIDO`/`N_PAGO`, define `paidAt` e `paymentMethod` do MP), ' +
        '`cancelled` → `CANCELADO` (de `PEDIDO`/`N_PAGO`), ' +
        '`refunded`/`charged_back` → `REEMBOLSADO` (de `PAGO`/`ENVIADO`/`ENTREGUE`). ' +
        'Pedidos inexistentes, sem `external_reference`, tipo não-payment ou status sem transição retornam `200 { received: true }`. ' +
        'O `mercadoPagoPaymentId` é salvo quando presente.',
      security: [],
      parameters: [
        {
          name: 'x-signature',
          in: 'header',
          required: true,
          schema: { type: 'string' },
          description: 'Assinatura enviada pelo Mercado Pago.',
        },
        {
          name: 'x-request-id',
          in: 'header',
          required: false,
          schema: { type: 'string' },
          description: 'ID da requisição enviado pelo Mercado Pago.',
        },
        {
          name: 'data.id',
          in: 'query',
          required: false,
          schema: { type: 'string' },
          description: 'ID do pagamento (alternativa ao corpo `data.id`).',
        },
        {
          name: 'type',
          in: 'query',
          required: false,
          schema: { type: 'string', example: 'payment' },
          description: 'Tipo da notificação (alternativa ao corpo `type`).',
        },
      ],
      requestBody: {
        required: false,
        content: {
          'application/json': {
            schema: ref('WebhookPayload'),
            example: {
              action: 'payment.updated',
              type: 'payment',
              data: { id: '1234567890' },
            },
          },
        },
      },
      responses: {
        200: jsonResponse(
          'Notificação recebida (processada ou ignorada).',
          {
            type: 'object',
            required: ['received'],
            properties: { received: { type: 'boolean', example: true } },
          },
          { received: true },
        ),
        401: errorResponse('Assinatura inválida ou ausente.', 'Não autorizado'),
        500: errorResponse('Erro ao consultar o pagamento no Mercado Pago.', 'Erro ao consultar pagamento'),
      },
    },
  },
};
