import { errorResponse, jsonResponse, ref } from '../helpers.js';

export const catalogPaths = {
  '/catalog': {
    get: {
      tags: ['Catálogo'],
      summary: 'Lista produtos ativos do catálogo',
      description:
        'Lista somente produtos com `active=true`, ordenados por `createdAt` descendente. ' +
        'Respostas não expõem `sku` nem `active`.',
      parameters: [
        { $ref: '#/components/parameters/Page' },
        { $ref: '#/components/parameters/Limit' },
        {
          name: 'search',
          in: 'query',
          required: false,
          schema: { type: 'string', minLength: 1, maxLength: 100 },
          description: 'Busca em `name` e `description` (case-insensitive).',
        },
        { $ref: '#/components/parameters/Material' },
        { $ref: '#/components/parameters/Occasion' },
      ],
      responses: {
        200: jsonResponse('Lista paginada de produtos do catálogo.', {
          type: 'object',
          required: ['data', 'meta'],
          properties: {
            data: { type: 'array', items: ref('CatalogProduct') },
            meta: ref('Meta'),
          },
        }, {
          data: [
            {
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
          ],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
        400: { $ref: '#/components/responses/ValidationError' },
      },
    },
  },
  '/catalog/{slug}': {
    get: {
      tags: ['Catálogo'],
      summary: 'Detalha um produto ativo pelo slug',
      parameters: [
        {
          name: 'slug',
          in: 'path',
          required: true,
          schema: {
            type: 'string',
            pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
            minLength: 2,
            maxLength: 180,
          },
          description: 'Slug do produto.',
          example: 'alianca-classica-prata',
        },
      ],
      responses: {
        200: jsonResponse('Produto do catálogo.', {
          type: 'object',
          required: ['product'],
          properties: { product: ref('CatalogProduct') },
        }, {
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
        }),
        400: { $ref: '#/components/responses/ValidationError' },
        404: errorResponse('Produto inativo ou inexistente.', 'Produto não encontrado'),
      },
    },
  },
};
