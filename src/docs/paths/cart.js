import { errorResponse, jsonResponse, ref, uuidParam } from '../helpers.js';

const cartExample = {
  cart: {
    id: 'e5f6a7b8-c9d0-4e1f-8a3b-4c5d6e7f8091',
    items: [
      {
        id: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
        productId: '0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d',
        quantity: 1,
        unitPrice: '349.90',
        subtotal: '349.90',
        available: true,
        createdAt: '2026-01-11T10:00:00.000Z',
        sizes: [
          { id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', type: 'FEMININO', size: '16.00', stock: 5 },
          { id: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e', type: 'MASCULINO', size: '20.00', stock: 4 },
        ],
        product: {
          id: '0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d',
          name: 'Aliança Clássica Prata',
          slug: 'alianca-classica-prata',
          description: 'Aliança em prata com acabamento polido.',
          price: '349.90',
          material: 'PRATA',
          occasion: ['CASAMENTO', 'NOIVADO'],
          pair: true,
          engravingAvailable: true,
          sizes: [
            { id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', type: 'FEMININO', size: '16.00', stock: 5 },
            { id: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e', type: 'MASCULINO', size: '20.00', stock: 4 },
          ],
          media: [
            {
              id: 'f6a7b8c9-d0e1-4f2a-9b3c-5d6e7f809123',
              position: 0,
              imageUrl:
                'https://exemplo.supabase.co/storage/v1/object/public/storage/products/0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d/2f7e6d5c-4b3a-4291-8f0e-1d2c3b4a5f6e.jpg',
              createdAt: '2026-01-10T14:22:31.000Z',
            },
          ],
          createdAt: '2026-01-10T14:22:31.000Z',
          updatedAt: '2026-01-10T14:22:31.000Z',
        },
      },
    ],
    totalItems: 1,
    totalPrice: '349.90',
    createdAt: '2026-01-11T09:59:00.000Z',
    updatedAt: '2026-01-11T10:00:00.000Z',
  },
};

const cartResponse = (description, example = cartExample) =>
  jsonResponse(description, {
    type: 'object',
    properties: { cart: ref('Cart') },
  }, example);

export const cartPaths = {
  '/cart': {
    get: {
      tags: ['Carrinho'],
      summary: 'Retorna o carrinho do usuário',
      description:
        'Se o usuário ainda não tiver carrinho salvo, retorna `{ "cart": {} }` sem criar registro. ' +
        'Itens são ordenados por `createdAt` crescente. `totalPrice` inclui itens indisponíveis.',
      security: [{ cookieAuth: [] }],
      responses: {
        200: jsonResponse('Carrinho do usuário (ou objeto vazio).', {
          type: 'object',
          properties: {
            cart: {
              oneOf: [ref('Cart'), { type: 'object', additionalProperties: false, example: {} }],
            },
          },
        }, cartExample),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    delete: {
      tags: ['Carrinho'],
      summary: 'Esvazia o carrinho',
      description: 'Remove o carrinho do usuário (itens em cascata).',
      security: [{ cookieAuth: [] }],
      responses: {
        204: { description: 'Carrinho removido.' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Usuário não possui carrinho.', 'Carrinho não encontrado'),
      },
    },
  },
  '/cart/items': {
    post: {
      tags: ['Carrinho'],
      summary: 'Adiciona um item ao carrinho',
      description:
        'Exige `Content-Type: application/json` (caso contrário `415`). Cria o carrinho automaticamente se não existir. ' +
        'Produto solitário (`pair=false`) exige `sizeId` de uma medida `UNICO`; produto par (`pair=true`) exige `femaleSizeId` (`FEMININO`) e `maleSizeId` (`MASCULINO`). ' +
        'A mesma combinação de produto + medidas soma a quantidade no item existente. Sempre retorna `200 { cart }`.',
      security: [{ cookieAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('AddCartItemRequest'),
            examples: {
              produtoSolitario: {
                summary: 'Produto solitário (UNICO)',
                description: 'Use `sizeId` com uma medida `UNICO` do produto.',
                value: {
                  productId: '0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d',
                  sizeId: 'c3d4e5f6-a7b8-4c9d-8e1f-2a3b4c5d6e7f',
                  quantity: 1,
                },
              },
              produtoPar: {
                summary: 'Produto par (FEMININO + MASCULINO)',
                description: 'Use `femaleSizeId` e `maleSizeId`; `quantity` é o número de pares.',
                value: {
                  productId: '0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d',
                  femaleSizeId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
                  maleSizeId: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
                  quantity: 1,
                },
              },
            },
          },
        },
      },
      responses: {
        200: cartResponse('Carrinho atualizado.'),
        400: {
          description:
            'Validação do corpo ou seleção de medidas inválida para o tipo do produto ' +
            '(`"Produto solitário exige uma medida UNICO"`, `"Produto par exige uma medida FEMININO e uma medida MASCULINO"`, `"Medida não pertence ao produto"`, etc.).',
          content: {
            'application/json': {
              schema: { oneOf: [ref('ValidationError'), ref('Error')] },
              example: {
                error: 'Erro de validação',
                issues: [{ code: 'invalid_format', path: ['productId'], message: 'UUID inválido' }],
              },
            },
          },
        },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Produto inexistente ou inativo.', 'Produto não encontrado'),
        409: errorResponse('Estoque insuficiente para a soma da quantidade.', 'Estoque insuficiente'),
        415: { $ref: '#/components/responses/UnsupportedMediaType' },
      },
    },
  },
  '/cart/items/{itemId}': {
    patch: {
      tags: ['Carrinho'],
      summary: 'Atualiza a quantidade de um item',
      description:
        'Define a quantidade absoluta do item. Exige `Content-Type: application/json` (caso contrário `415`). ' +
        'O item deve pertencer ao carrinho do usuário autenticado.',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('itemId', 'ID do item do carrinho.')],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('UpdateCartItemRequest'),
            example: { quantity: 2 },
          },
        },
      },
      responses: {
        200: cartResponse('Carrinho atualizado.'),
        400: { $ref: '#/components/responses/ValidationError' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse(
          'Item não encontrado no carrinho ou produto do item inativo (`"Produto não encontrado"`).',
          'Item não encontrado no carrinho',
        ),
        409: errorResponse(
          'Seleção de medidas inválida para o produto (`"Produto indisponível"`) ou estoque insuficiente (`"Estoque insuficiente"`).',
          'Estoque insuficiente',
        ),
        415: { $ref: '#/components/responses/UnsupportedMediaType' },
      },
    },
    delete: {
      tags: ['Carrinho'],
      summary: 'Remove um item do carrinho',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('itemId', 'ID do item do carrinho.')],
      responses: {
        204: { description: 'Item removido.' },
        400: { $ref: '#/components/responses/ValidationError' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Item não encontrado no carrinho.', 'Item não encontrado no carrinho'),
      },
    },
  },
};


