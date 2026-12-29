import { errorResponse, jsonResponse, ref, uuidParam } from '../helpers.js';

const orderExample = {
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
  createdAt: '2026-01-11T10:05:00.000Z',
  updatedAt: '2026-01-11T10:05:00.000Z',
};

export const orderPaths = {
  '/checkout': {
    post: {
      tags: ['Checkout'],
      summary: 'Finaliza o carrinho e cria um pedido',
      description:
        'Cria a preferência no Mercado Pago (Checkout Pro) e, em transação, reserva o estoque de cada medida selecionada, ' +
        'cria o pedido (`PEDIDO`) com snapshots dos itens e remove o carrinho do usuário. ' +
        'O corpo deve listar exatamente os itens do carrinho (mesmos `cartItemId`, sem duplicados). ' +
        'Preço e frete são calculados no servidor (`shippingPrice` atual é `0.00`). ' +
        'Exige `Content-Type: application/json` (`415` caso contrário).',
      security: [{ cookieAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('CheckoutRequest'),
            example: {
              address: 'Rua das Flores, 123',
              city: 'São Paulo',
              state: 'SP',
              zipCode: '01001-000',
              complement: 'Apto 42',
              items: [
                {
                  cartItemId: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
                  materialChoice: 'PRATA_925',
                  engraving: true,
                  engravingMale: 'Para sempre',
                  engravingFemale: 'Com amor',
                },
              ],
            },
          },
        },
      },
      responses: {
        201: jsonResponse('Pedido criado e carrinho removido.', {
          type: 'object',
          required: ['order', 'initPoint'],
          properties: {
            order: ref('Order'),
            initPoint: {
              type: 'string',
              format: 'uri',
              description: 'URL de redirecionamento do Checkout Pro do Mercado Pago.',
            },
          },
        }, {
          order: orderExample,
          initPoint:
            'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1234567890-abcd1234-efgh5678',
        }),
        400: {
          description:
            'Validação do corpo, carrinho vazio (`"Carrinho vazio"`) ou divergência de itens ' +
            '(`"Itens do checkout não correspondem ao carrinho"`).',
          content: {
            'application/json': {
              schema: { oneOf: [ref('ValidationError'), ref('Error')] },
              example: {
                error: 'Erro de validação',
                issues: [
                  {
                    code: 'custom',
                    path: ['items', 0, 'engravingMale'],
                    message: 'Gravação masculina é obrigatória quando engraving é verdadeiro',
                  },
                ],
              },
            },
          },
        },
        401: { $ref: '#/components/responses/Unauthorized' },
        409: errorResponse(
          'Produto inativo ou seleção inválida (`"Produto indisponível"`) ou estoque insuficiente (`"Estoque insuficiente"`).',
          'Estoque insuficiente',
        ),
        415: { $ref: '#/components/responses/UnsupportedMediaType' },
        502: errorResponse(
          'Falha ao criar a preferência no Mercado Pago. Carrinho e estoque permanecem inalterados. ' +
            'A mensagem interna é ocultada pelo tratador global de erros.',
          'Erro interno do servidor',
        ),
      },
    },
  },
  '/orders': {
    get: {
      tags: ['Pedidos'],
      summary: 'Lista os pedidos do usuário autenticado',
      description: 'Retorna apenas pedidos do próprio usuário, ordenados por `createdAt` descendente.',
      security: [{ cookieAuth: [] }],
      parameters: [
        { $ref: '#/components/parameters/Page' },
        { $ref: '#/components/parameters/Limit' },
        { $ref: '#/components/parameters/OrderStatus' },
      ],
      responses: {
        200: jsonResponse('Lista paginada de pedidos.', {
          type: 'object',
          required: ['data', 'meta'],
          properties: {
            data: { type: 'array', items: ref('Order') },
            meta: ref('Meta'),
          },
        }, {
          data: [orderExample],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
        400: { $ref: '#/components/responses/ValidationError' },
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/orders/{id}': {
    get: {
      tags: ['Pedidos'],
      summary: 'Detalha um pedido do usuário autenticado',
      description: 'Retorna `404` para pedido inexistente ou de outro usuário.',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('id', 'ID do pedido.')],
      responses: {
        200: jsonResponse('Pedido encontrado.', {
          type: 'object',
          required: ['order'],
          properties: { order: ref('Order') },
        }, { order: orderExample }),
        400: { $ref: '#/components/responses/ValidationError' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Pedido inexistente ou de outro usuário.', 'Pedido não encontrado'),
      },
    },
  },
};
