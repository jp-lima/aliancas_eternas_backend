import { errorResponse, jsonResponse, ref, uuidParam } from '../helpers.js';

const productExample = {
  id: '0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d',
  name: 'Aliança Clássica Prata',
  slug: 'alianca-classica-prata',
  sku: 'ALI-PR-001',
  description: 'Aliança em prata com acabamento polido.',
  price: '349.90',
  material: 'PRATA',
  occasion: ['CASAMENTO', 'NOIVADO'],
  pair: true,
  engravingAvailable: true,
  active: true,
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
};

const adminAuthErrors = {
  401: { $ref: '#/components/responses/Unauthorized' },
  403: { $ref: '#/components/responses/Forbidden' },
};

const productResponse = (description, example = { product: productExample }) =>
  jsonResponse(description, {
    type: 'object',
    required: ['product'],
    properties: { product: ref('AdminProduct') },
  }, example);

export const adminProductPaths = {
  '/admin/products': {
    get: {
      tags: ['Admin - Produtos'],
      summary: 'Lista todos os produtos (visão admin)',
      description:
        'Requer papel `ADMIN`. Lista produtos ativos e inativos, ordenados por `createdAt` descendente, com `sku` e `active`.',
      security: [{ cookieAuth: [] }],
      parameters: [
        { $ref: '#/components/parameters/Page' },
        { $ref: '#/components/parameters/Limit' },
        {
          name: 'search',
          in: 'query',
          required: false,
          schema: { type: 'string', minLength: 1, maxLength: 100 },
          description: 'Busca em `name`, `slug` e `sku` (case-insensitive).',
        },
        { $ref: '#/components/parameters/Material' },
        { $ref: '#/components/parameters/Occasion' },
        {
          name: 'active',
          in: 'query',
          required: false,
          schema: { type: 'string', enum: ['true', 'false'] },
          description: 'Filtra por status de ativação.',
        },
      ],
      responses: {
        200: jsonResponse('Lista paginada de produtos (visão admin).', {
          type: 'object',
          required: ['data', 'meta'],
          properties: {
            data: { type: 'array', items: ref('AdminProduct') },
            meta: ref('Meta'),
          },
        }, {
          data: [productExample],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
        400: { $ref: '#/components/responses/ValidationError' },
        ...adminAuthErrors,
      },
    },
    post: {
      tags: ['Admin - Produtos'],
      summary: 'Cria um produto',
      description:
        'Requer papel `ADMIN` e `Content-Type: multipart/form-data` (`415` para outros tipos). ' +
        'A mídia é gerenciada na mesma requisição: `files` são pareados por índice com `positions` (posições 0–2, até 3 arquivos). ' +
        'Se `slug` não for enviado, é gerado a partir de `name` (com sufixo numérico em caso de conflito). ' +
        'Produto solitário (`pair=false`) aceita apenas medidas `UNICO`; produto par (`pair=true`) exige ao menos uma `FEMININO` e uma `MASCULINO` e não aceita `UNICO`.',
      security: [{ cookieAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: ref('CreateProductRequest'),
            example: {
              name: 'Aliança Clássica Prata',
              sku: 'ALI-PR-001',
              description: 'Aliança em prata com acabamento polido.',
              price: '349.90',
              material: 'PRATA',
              occasion: ['CASAMENTO', 'NOIVADO'],
              pair: 'true',
              engravingAvailable: 'true',
              sizes:
                '[{"type":"FEMININO","size":16,"stock":5},{"type":"MASCULINO","size":20,"stock":4}]',
              positions: '[0]',
              files: '(arquivo de imagem image/jpeg, image/png ou image/webp)',
            },
          },
        },
      },
      responses: {
        201: productResponse('Produto criado.'),
        400: {
          description:
            'Validação dos campos, regras de `pair` × `sizes` ou mídia inválida ' +
            '(`"Quantidade de positions diferente da quantidade de files"`, `"Posição não pode ser removida e substituída na mesma requisição"`, etc.).',
          content: {
            'application/json': {
              schema: { oneOf: [ref('ValidationError'), ref('Error')] },
              example: {
                error: 'Erro de validação',
                issues: [
                  {
                    code: 'custom',
                    path: ['sizes', 0, 'size'],
                    message: 'Medida duplicada',
                  },
                ],
              },
            },
          },
        },
        ...adminAuthErrors,
        409: errorResponse('Slug manual já utilizado.', 'Slug já está em uso'),
        413: errorResponse('Arquivo maior que 5 MB.', 'Arquivo muito grande'),
        415: errorResponse(
          'Content-Type diferente de multipart/form-data (`"Tipo de conteúdo não suportado"`) ou arquivo com MIME não permitido (`"Tipo de arquivo não suportado"`).',
          'Tipo de conteúdo não suportado',
        ),
      },
    },
  },
  '/admin/products/{id}': {
    get: {
      tags: ['Admin - Produtos'],
      summary: 'Detalha um produto (visão admin)',
      description: 'Requer papel `ADMIN`.',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('id', 'ID do produto.')],
      responses: {
        200: productResponse('Produto encontrado.'),
        400: { $ref: '#/components/responses/ValidationError' },
        ...adminAuthErrors,
        404: errorResponse('Produto inexistente.', 'Produto não encontrado'),
      },
    },
    patch: {
      tags: ['Admin - Produtos'],
      summary: 'Atualiza um produto',
      description:
        'Requer papel `ADMIN` e `Content-Type: multipart/form-data` (`415` para outros tipos). Todos os campos são opcionais, mas é necessário enviar ao menos um campo reconhecido. ' +
        '`sizes`, quando enviado, sincroniza por `(type, size)`: atualiza `stock` das existentes, cria novas e remove as ausentes. ' +
        'Medida vinculada a pedido não pode ser removida (`409 "Medida vinculada a pedido não pode ser removida"`); itens de carrinho com a medida removida são excluídos. ' +
        'Mídia: `positions` com `files` substitui posição ocupada (remove a mídia antiga e o arquivo do Storage) ou adiciona em posição vazia; ' +
        'posições não citadas ficam intactas; `removePositions` remove mídias; a mesma posição em `positions` e `removePositions` retorna `400`.',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('id', 'ID do produto.')],
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: ref('UpdateProductRequest'),
            example: {
              price: '379.90',
              active: 'true',
              sizes:
                '[{"type":"FEMININO","size":16,"stock":7},{"type":"MASCULINO","size":20,"stock":4}]',
              positions: '[0]',
              removePositions: '[1]',
            },
          },
        },
      },
      responses: {
        200: productResponse('Produto atualizado.', {
          product: {
            ...productExample,
            price: '379.90',
            updatedAt: '2026-01-12T09:30:00.000Z',
          },
        }),
        400: {
          description:
            'Validação dos campos, nenhum campo para atualizar, regras de `pair` × `sizes` ou conflito entre `positions` e `removePositions`.',
          content: {
            'application/json': {
              schema: { oneOf: [ref('ValidationError'), ref('Error')] },
              example: {
                error: 'Erro de validação',
                issues: [
                  {
                    code: 'custom',
                    path: [],
                    message: 'Nenhum campo para atualizar',
                  },
                ],
              },
            },
          },
        },
        ...adminAuthErrors,
        404: errorResponse('Produto inexistente.', 'Produto não encontrado'),
        409: errorResponse(
          'Slug em uso, conflito ao atualizar mídia, medida já cadastrada/duplicada ou medida vinculada a pedido.',
          'Slug já está em uso',
        ),
        413: errorResponse('Arquivo maior que 5 MB.', 'Arquivo muito grande'),
        415: errorResponse(
          'Content-Type diferente de multipart/form-data ou arquivo com MIME não permitido.',
          'Tipo de conteúdo não suportado',
        ),
      },
    },
    delete: {
      tags: ['Admin - Produtos'],
      summary: 'Exclui um produto',
      description:
        'Requer papel `ADMIN`. Exclusão definitiva do produto: medidas e mídias são removidas em cascata; itens de carrinho do produto também. ' +
        'Produto referenciado por pedido não pode ser excluído (restrição de integridade do banco).',
      security: [{ cookieAuth: [] }],
      parameters: [uuidParam('id', 'ID do produto.')],
      responses: {
        204: { description: 'Produto excluído.' },
        400: { $ref: '#/components/responses/ValidationError' },
        ...adminAuthErrors,
        404: errorResponse('Produto inexistente.', 'Produto não encontrado'),
        500: errorResponse(
          'Erro interno (por exemplo, produto vinculado a pedido não pode ser excluído pela restrição de integridade).',
          'Erro interno do servidor',
        ),
      },
    },
  },
};


