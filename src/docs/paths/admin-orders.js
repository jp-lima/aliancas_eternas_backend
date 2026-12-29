import { errorResponse, jsonResponse, ref, uuidParam } from '../helpers.js';

const adminOrderExample = {
  id: 'c3d4e5f6-a7b8-4c9d-8e1f-2a3b4c5d6e7f',
  status: 'PEDIDO',
  totalPrice: '349.90',
  shippingPrice: '0.00',
  paymentMethod: 'MERCADO_PAGO',
  paidAt: null,
  address: 'Rua das Flores, 123',
  city: 'São Paulo',
  state: 'SP',
  zipCode: '01001-000',
  complement: 'Apto 42',
  items: [
    {
      id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      productId: '0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d',
      productName: 'Aliança Clássica Prata',
      unitPrice: '349.90',
      quantity: 1,
      materialChoice: 'PRATA_925',
      engraving: true,
      engravingMale: 'Para sempre',
      engravingFemale: 'Com amor',
      sizes: [
        { type: 'FEMININO', size: '16.00' },
        { type: 'MASCULINO', size: '20.00' },
      ],
    },
  ],
  mercadoPagoPreferenceId: '1234567890-abcd1234-efgh5678',
  mercadoPagoPaymentId: null,
  user: {
    id: 'd4e5f6a7-b8c9-4d0e-9f2a-3b4c5d6e7f80',
    name: 'João Silva',
    email: 'joao@example.com',
  },
  createdAt: '2026-01-11T10:05:00.000Z',
  updatedAt: '2026-01-11T10:05:00.000Z',
};

const adminAuthErrors = {
  401: { $ref: '#/components/responses/Unauthorized' },
  403: { $ref: '#/components/responses/Forbidden' },
};

export const adminOrderPaths = {
  '/admin/orders': {
    get: {
      tags: ['Admin - Pedidos'],
      summary: 'Lista todos os pedidos',
      description:
        'Requer papel `ADMIN`. Lista pedidos de todos os usuários ordenados por `createdAt` descendente, ' +
        'com dados do usuário e IDs do Mercado Pago.',
      security: [{ cookieAuth: [] }],
      parameters: [
        { $ref: '#/components/parameters/Page' },
        { $ref: '#/components/parameters/Limit' },
        { $ref: '#/components/parameters/OrderStatus' },
        {
          name: 'userId',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'uuid' },
          description: 'Filtra pelo usuário dono do pedido.',
        },
        {
          name: 'createdFrom',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date', example: '2026-01-01' },
          description: 'Data inicial (YYYY-MM-DD, inclusive, UTC).',
        },
        {
          name: 'createdTo',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date', example: '2026-01-31' },
          description: 'Data final (YYYY-MM-DD, inclusive, UTC).',
        },
      ],
      responses: {
        200: jsonResponse('Lista paginada de pedidos (visão admin).', {
          type: 'object',
          required: ['data', 'meta'],
          properties: {
            data: { type: 'array', items: ref('AdminOrder') },
            meta: ref('Meta'),
          },
        }, {
          data: [adminOrderExample],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
        400: { $ref: '#/components/responses/ValidationError' },
        ...adminAuthErrors,
      },
    },
  },
  '/admin/orders/{id}': {
    get: {
      tags: ['Admin - Pedidos'],
      summary: 'Detalha um pedido (visão admin)',
      description: 'Requer papel `ADMIN`.',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('id', 'ID do pedido.')],
      responses: {
        200: jsonResponse('Pedido encontrado.', {
          type: 'object',
          required: ['order'],
          properties: { order: ref('AdminOrder') },
        }, { order: adminOrderExample }),
        400: { $ref: '#/components/responses/ValidationError' },
        ...adminAuthErrors,
        404: errorResponse('Pedido inexistente.', 'Pedido não encontrado'),
      },
    },
  },
  '/admin/orders/{id}/status': {
    patch: {
      tags: ['Admin - Pedidos'],
      summary: 'Altera o status de um pedido',
      description:
        'Requer papel `ADMIN` e `Content-Type: application/json` (`415` caso contrário). Aceita qualquer status do enum. ' +
        'O estoque é ajustado pela classe do status: reservado (`PEDIDO`, `PAGO`, `ENVIADO`, `ENTREGUE`) já está debitado; ' +
        'devolvido (`N_PAGO`, `CANCELADO`, `REEMBOLSADO`) já está devolvido. ' +
        'Transição reservado → devolvido incrementa o estoque das medidas; devolvido → reservado decrementa (pode ficar negativo). ' +
        'Mesmo status é no-op. A mudança é condicional ao status atual (proteção contra concorrência).',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('id', 'ID do pedido.')],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('UpdateOrderStatusRequest'),
            example: { status: 'PAGO' },
          },
        },
      },
      responses: {
        200: jsonResponse('Status atualizado.', {
          type: 'object',
          required: ['order'],
          properties: { order: ref('AdminOrder') },
        }, {
          order: { ...adminOrderExample, status: 'PAGO', paidAt: '2026-01-11T10:10:00.000Z', paymentMethod: 'pix' },
        }),
        400: { $ref: '#/components/responses/ValidationError' },
        ...adminAuthErrors,
        404: errorResponse('Pedido inexistente.', 'Pedido não encontrado'),
        415: { $ref: '#/components/responses/UnsupportedMediaType' },
      },
    },
  },
};
