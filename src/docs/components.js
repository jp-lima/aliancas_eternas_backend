const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const decimalString = {
  type: 'string',
  pattern: '^\\d+\\.\\d{2}$',
  description: 'Valor decimal formatado com 2 casas decimais (string).',
};

const errorResponse = (description, example) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/Error' },
      example,
    },
  },
});

export const components = {
  securitySchemes: {
    cookieAuth: {
      type: 'apiKey',
      in: 'cookie',
      name: 'access_token',
      description:
        'JWT de acesso (HS256) armazenado em cookie httpOnly `access_token` (path `/`, 15 min por padrão). ' +
        'O cookie `refresh_token` (path `/auth`, 30 dias) é usado apenas por `POST /auth/refresh` e `POST /auth/logout`.',
    },
  },
  parameters: {
    Page: {
      name: 'page',
      in: 'query',
      required: false,
      schema: { type: 'integer', minimum: 1, default: 1 },
      description: 'Página (começa em 1).',
    },
    Limit: {
      name: 'limit',
      in: 'query',
      required: false,
      schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      description: 'Quantidade de itens por página (1 a 100).',
    },
    Search: {
      name: 'search',
      in: 'query',
      required: false,
      schema: { type: 'string', minLength: 1, maxLength: 100 },
      description: 'Busca textual (1 a 100 caracteres).',
    },
    Material: {
      name: 'material',
      in: 'query',
      required: false,
      schema: { $ref: '#/components/schemas/Material' },
      description: 'Filtra por material.',
    },
    Occasion: {
      name: 'occasion',
      in: 'query',
      required: false,
      schema: { $ref: '#/components/schemas/Occasion' },
      description: 'Filtra produtos que contenham a ocasião.',
    },
    OrderStatus: {
      name: 'status',
      in: 'query',
      required: false,
      schema: { $ref: '#/components/schemas/OrderStatus' },
      description: 'Filtra por status do pedido.',
    },
  },
  responses: {
    Unauthorized: errorResponse('Não autenticado: cookie `access_token` ausente, inválido ou expirado.', {
      error: 'Não autorizado',
    }),
    Forbidden: errorResponse('Autenticado, porém sem permissão para acessar o recurso.', {
      error: 'Acesso negado',
    }),
    ValidationError: {
      description: 'Corpo, query ou parâmetro inválido (Zod).',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/ValidationError' },
          example: {
            error: 'Erro de validação',
            issues: [
              {
                code: 'too_small',
                path: ['email'],
                message: 'Email inválido',
              },
            ],
          },
        },
      },
    },
    TooManyRequests: errorResponse('Limite de requisições excedido (rate limit).', {
      error: 'Muitas requisições',
    }),
    UnsupportedMediaType: errorResponse(
      'Tipo de conteúdo não suportado (a rota exige JSON ou multipart/form-data).',
      { error: 'Tipo de conteúdo não suportado' },
    ),
    InternalError: errorResponse('Erro interno do servidor.', {
      error: 'Erro interno do servidor',
    }),
  },
  schemas: {
    Error: {
      type: 'object',
      required: ['error'],
      properties: {
        error: { type: 'string', description: 'Mensagem de erro em português.' },
      },
      example: { error: 'Mensagem de erro' },
    },
    ValidationIssue: {
      type: 'object',
      properties: {
        code: { type: 'string', example: 'invalid_type' },
        path: {
          type: 'array',
          items: { oneOf: [{ type: 'string' }, { type: 'number' }] },
          example: ['sizes', 0, 'stock'],
        },
        message: { type: 'string', example: 'Campo obrigatório' },
      },
    },
    ValidationError: {
      type: 'object',
      required: ['error', 'issues'],
      properties: {
        error: { type: 'string', example: 'Erro de validação' },
        issues: {
          type: 'array',
          items: { $ref: '#/components/schemas/ValidationIssue' },
        },
      },
    },
    Material: {
      type: 'string',
      enum: ['PRATA', 'MOEDA_ANTIGA_BANHO_OURO_18K', 'ACO_INOXIDAVEL'],
      description: 'Material do produto.',
      example: 'PRATA',
    },
    Occasion: {
      type: 'string',
      enum: ['CASAMENTO', 'NAMORO', 'NOIVADO', 'FORMATURA', 'BODAS'],
      description: 'Ocasião de uso do produto.',
      example: 'CASAMENTO',
    },
    SizeType: {
      type: 'string',
      enum: ['FEMININO', 'MASCULINO', 'UNICO'],
      description:
        'Tipo de medida. Produto solitário (`pair=false`) usa apenas `UNICO`; produto par (`pair=true`) usa `FEMININO` e `MASCULINO`.',
      example: 'FEMININO',
    },
    OrderStatus: {
      type: 'string',
      enum: ['PEDIDO', 'N_PAGO', 'PAGO', 'ENVIADO', 'ENTREGUE', 'CANCELADO', 'REEMBOLSADO'],
      description: 'Status do pedido.',
      example: 'PEDIDO',
    },
    User: {
      type: 'object',
      required: ['id', 'email', 'name', 'role', 'createdAt', 'updatedAt'],
      properties: {
        id: uuid,
        email: { type: 'string', format: 'email' },
        name: { type: 'string' },
        gender: { type: 'string', nullable: true },
        birthday: { type: 'string', format: 'date', nullable: true },
        phone: { type: 'string', nullable: true },
        cpf: { type: 'string', nullable: true },
        role: { type: 'string', enum: ['USER', 'ADMIN'] },
        createdAt: dateTime,
        updatedAt: dateTime,
      },
      example: {
        id: 'd4e5f6a7-b8c9-4d0e-9f2a-3b4c5d6e7f80',
        email: 'joao@example.com',
        name: 'João Silva',
        gender: 'MASCULINO',
        birthday: '1990-05-15',
        phone: '11999998888',
        cpf: '12345678900',
        role: 'USER',
        createdAt: '2026-01-10T14:22:31.000Z',
        updatedAt: '2026-01-10T14:22:31.000Z',
      },
    },
    ProductSize: {
      type: 'object',
      required: ['id', 'type', 'size', 'stock'],
      properties: {
        id: uuid,
        type: { $ref: '#/components/schemas/SizeType' },
        size: decimalString,
        stock: { type: 'integer', minimum: 0 },
      },
      example: {
        id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        type: 'FEMININO',
        size: '16.00',
        stock: 5,
      },
    },
    ProductMedia: {
      type: 'object',
      required: ['id', 'position', 'imageUrl', 'createdAt'],
      properties: {
        id: uuid,
        position: { type: 'integer', minimum: 0, maximum: 2, description: 'Posição da mídia (0 a 2).' },
        imageUrl: { type: 'string', format: 'uri' },
        createdAt: dateTime,
      },
      example: {
        id: 'f6a7b8c9-d0e1-4f2a-9b3c-5d6e7f809123',
        position: 0,
        imageUrl:
          'https://exemplo.supabase.co/storage/v1/object/public/storage/products/0f9d1c8a-7b2e-4c4f-9a3d-2b1e5f6a7c8d/2f7e6d5c-4b3a-4291-8f0e-1d2c3b4a5f6e.jpg',
        createdAt: '2026-01-10T14:22:31.000Z',
      },
    },
    CatalogProduct: {
      type: 'object',
      required: [
        'id',
        'name',
        'slug',
        'description',
        'price',
        'material',
        'occasion',
        'pair',
        'engravingAvailable',
        'sizes',
        'media',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        id: uuid,
        name: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        price: decimalString,
        material: { $ref: '#/components/schemas/Material' },
        occasion: {
          type: 'array',
          items: { $ref: '#/components/schemas/Occasion' },
        },
        pair: { type: 'boolean', description: '`true` para aliança de par.' },
        engravingAvailable: { type: 'boolean' },
        sizes: {
          type: 'array',
          items: { $ref: '#/components/schemas/ProductSize' },
          description: 'Medidas do produto ordenadas por `size`.',
        },
        media: {
          type: 'array',
          items: { $ref: '#/components/schemas/ProductMedia' },
          description: 'Mídias ordenadas por `position`.',
        },
        createdAt: dateTime,
        updatedAt: dateTime,
      },
      example: {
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
    AdminProduct: {
      allOf: [
        { $ref: '#/components/schemas/CatalogProduct' },
        {
          type: 'object',
          required: ['sku', 'active'],
          properties: {
            sku: { type: 'string', nullable: true },
            active: { type: 'boolean' },
          },
        },
      ],
      example: {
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
      },
    },
    Meta: {
      type: 'object',
      required: ['page', 'limit', 'total', 'totalPages'],
      properties: {
        page: { type: 'integer', minimum: 1 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        total: { type: 'integer', minimum: 0 },
        totalPages: { type: 'integer', minimum: 0 },
      },
      example: { page: 1, limit: 20, total: 1, totalPages: 1 },
    },
    CartItem: {
      type: 'object',
      required: [
        'id',
        'productId',
        'quantity',
        'unitPrice',
        'subtotal',
        'available',
        'createdAt',
        'sizes',
        'product',
      ],
      properties: {
        id: uuid,
        productId: uuid,
        quantity: { type: 'integer', minimum: 1 },
        unitPrice: decimalString,
        subtotal: decimalString,
        available: {
          type: 'boolean',
          description:
            '`true` quando o produto está ativo, a seleção de medidas é válida para `pair` e todas as medidas têm estoque suficiente para `quantity`.',
        },
        createdAt: dateTime,
        sizes: {
          type: 'array',
          items: { $ref: '#/components/schemas/ProductSize' },
          description:
            'Medidas selecionadas no carrinho, ordenadas por tipo (`FEMININO`, `MASCULINO`, `UNICO`) e depois por `size`.',
        },
        product: { $ref: '#/components/schemas/CatalogProduct' },
      },
      example: {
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
    },
    Cart: {
      type: 'object',
      required: ['id', 'items', 'totalItems', 'totalPrice', 'createdAt', 'updatedAt'],
      properties: {
        id: uuid,
        items: {
          type: 'array',
          items: { $ref: '#/components/schemas/CartItem' },
          description: 'Itens ordenados por `createdAt` crescente.',
        },
        totalItems: { type: 'integer', minimum: 0, description: 'Soma das quantidades.' },
        totalPrice: {
          ...decimalString,
          description: 'Soma dos subtotais de todos os itens (inclui itens indisponíveis).',
        },
        createdAt: dateTime,
        updatedAt: dateTime,
      },
      example: {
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
    },
    OrderItemSize: {
      type: 'object',
      required: ['type', 'size'],
      properties: {
        type: { $ref: '#/components/schemas/SizeType' },
        size: decimalString,
      },
      example: { type: 'FEMININO', size: '16.00' },
    },
    OrderItem: {
      type: 'object',
      required: [
        'id',
        'productId',
        'productName',
        'unitPrice',
        'quantity',
        'materialChoice',
        'engraving',
        'engravingMale',
        'engravingFemale',
      ],
      properties: {
        id: uuid,
        productId: uuid,
        productName: { type: 'string', description: 'Nome do produto no momento do pedido.' },
        unitPrice: decimalString,
        quantity: { type: 'integer', minimum: 1 },
        materialChoice: {
          type: 'string',
          enum: ['PRATA_925', 'PRATA_950'],
          nullable: true,
        },
        engraving: { type: 'boolean' },
        engravingMale: { type: 'string', maxLength: 14, nullable: true },
        engravingFemale: { type: 'string', maxLength: 14, nullable: true },
        sizes: {
          type: 'array',
          items: { $ref: '#/components/schemas/OrderItemSize' },
          description: 'Medidas selecionadas, ordenadas por tipo e tamanho.',
        },
      },
      example: {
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
    },
    Order: {
      type: 'object',
      required: [
        'id',
        'status',
        'totalPrice',
        'shippingPrice',
        'paymentMethod',
        'paidAt',
        'address',
        'city',
        'state',
        'zipCode',
        'complement',
        'items',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        id: uuid,
        status: { $ref: '#/components/schemas/OrderStatus' },
        totalPrice: { ...decimalString, description: 'Total dos itens + frete.' },
        shippingPrice: decimalString,
        paymentMethod: { type: 'string', example: 'MERCADO_PAGO' },
        paidAt: { type: 'string', format: 'date-time', nullable: true },
        address: { type: 'string' },
        city: { type: 'string' },
        state: { type: 'string', minLength: 2, maxLength: 2 },
        zipCode: { type: 'string', example: '01001-000' },
        complement: { type: 'string', nullable: true },
        items: {
          type: 'array',
          items: { $ref: '#/components/schemas/OrderItem' },
        },
        createdAt: dateTime,
        updatedAt: dateTime,
      },
      example: {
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
      },
    },
    AdminOrder: {
      allOf: [
        { $ref: '#/components/schemas/Order' },
        {
          type: 'object',
          required: ['mercadoPagoPreferenceId', 'mercadoPagoPaymentId', 'user'],
          properties: {
            mercadoPagoPreferenceId: { type: 'string', nullable: true },
            mercadoPagoPaymentId: { type: 'string', nullable: true },
            user: {
              type: 'object',
              required: ['id', 'name', 'email'],
              properties: {
                id: uuid,
                name: { type: 'string' },
                email: { type: 'string', format: 'email' },
              },
            },
          },
        },
      ],
      example: {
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
      },
    },
    RegisterRequest: {
      type: 'object',
      required: ['name', 'email', 'password'],
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 100, example: 'João Silva' },
        email: { type: 'string', format: 'email', example: 'joao@example.com' },
        password: { type: 'string', minLength: 8, maxLength: 128, format: 'password' },
        gender: { type: 'string', maxLength: 30, nullable: true, example: 'MASCULINO' },
        birthday: {
          type: 'string',
          format: 'date',
          nullable: true,
          example: '1990-05-15',
          description: 'Data no formato `YYYY-MM-DD`.',
        },
        phone: { type: 'string', maxLength: 20, nullable: true, example: '11999998888' },
        cpf: { type: 'string', maxLength: 14, nullable: true, example: '12345678900' },
      },
      example: {
        name: 'João Silva',
        email: 'joao@example.com',
        password: 'senhaForte123',
        gender: 'MASCULINO',
        birthday: '1990-05-15',
        phone: '11999998888',
        cpf: '12345678900',
      },
    },
    LoginRequest: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email', example: 'joao@example.com' },
        password: { type: 'string', minLength: 1, maxLength: 128, format: 'password' },
      },
      example: { email: 'joao@example.com', password: 'senhaForte123' },
    },
    AddCartItemRequest: {
      type: 'object',
      required: ['productId', 'quantity'],
      properties: {
        productId: { ...uuid, description: 'ID do produto ativo.' },
        quantity: { type: 'integer', minimum: 1, example: 1 },
        sizeId: {
          ...uuid,
          description:
            'Medida `UNICO` do produto. Obrigatório quando `pair=false` (produto solitário); proibido quando `pair=true`.',
        },
        femaleSizeId: {
          ...uuid,
          description:
            'Medida `FEMININO` do produto. Obrigatório quando `pair=true` (produto par); proibido quando `pair=false`.',
        },
        maleSizeId: {
          ...uuid,
          description:
            'Medida `MASCULINO` do produto. Obrigatório quando `pair=true` (produto par); proibido quando `pair=false`.',
        },
      },
    },
    UpdateCartItemRequest: {
      type: 'object',
      required: ['quantity'],
      properties: {
        quantity: { type: 'integer', minimum: 1, description: 'Quantidade absoluta do item.' },
      },
      example: { quantity: 2 },
    },
    CheckoutItem: {
      type: 'object',
      required: ['cartItemId'],
      properties: {
        cartItemId: { ...uuid, description: 'ID de um item do carrinho do usuário.' },
        materialChoice: {
          type: 'string',
          enum: ['PRATA_925', 'PRATA_950'],
          description: 'Material escolhido para o item (opcional).',
        },
        engraving: {
          type: 'boolean',
          default: false,
          description: 'Quando `true`, exige `engravingMale` e `engravingFemale`.',
        },
        engravingMale: {
          type: 'string',
          maxLength: 14,
          nullable: true,
          description: 'Texto de gravação masculina (até 14 caracteres).',
        },
        engravingFemale: {
          type: 'string',
          maxLength: 14,
          nullable: true,
          description: 'Texto de gravação feminina (até 14 caracteres).',
        },
      },
    },
    CheckoutRequest: {
      type: 'object',
      required: ['address', 'city', 'state', 'zipCode', 'items'],
      properties: {
        address: { type: 'string', minLength: 1, maxLength: 200, example: 'Rua das Flores, 123' },
        city: { type: 'string', minLength: 1, maxLength: 100, example: 'São Paulo' },
        state: {
          type: 'string',
          pattern: '^[A-Za-z]{2}$',
          example: 'SP',
          description: 'Sigla do estado com 2 letras.',
        },
        zipCode: {
          type: 'string',
          pattern: '^\\d{5}-?\\d{3}$',
          example: '01001-000',
          description: 'CEP com ou sem hífen.',
        },
        complement: { type: 'string', maxLength: 200, example: 'Apto 42' },
        items: {
          type: 'array',
          minItems: 1,
          items: { $ref: '#/components/schemas/CheckoutItem' },
          description:
            'Deve conter exatamente os mesmos `cartItemId` do carrinho (sem duplicados, sem faltar itens).',
        },
      },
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
    UpdateOrderStatusRequest: {
      type: 'object',
      required: ['status'],
      properties: {
        status: { $ref: '#/components/schemas/OrderStatus' },
      },
      example: { status: 'PAGO' },
    },
    CreateProductRequest: {
      type: 'object',
      required: ['name', 'description', 'price', 'material', 'occasion', 'sizes'],
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 150, example: 'Aliança Clássica Prata' },
        slug: {
          type: 'string',
          minLength: 2,
          maxLength: 180,
          pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
          description:
            'Opcional. Se omitido, é gerado automaticamente a partir de `name` (sufixo numérico em caso de conflito).',
        },
        sku: {
          type: 'string',
          maxLength: 100,
          nullable: true,
          description: 'Opcional. String vazia é tratada como `null`.',
        },
        description: {
          type: 'string',
          minLength: 1,
          maxLength: 5000,
          example: 'Aliança em prata com acabamento polido.',
        },
        price: {
          type: 'number',
          exclusiveMinimum: true,
          minimum: 0,
          maximum: 99999999.99,
          example: 349.9,
        },
        material: { $ref: '#/components/schemas/Material' },
        occasion: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          uniqueItems: true,
          items: { $ref: '#/components/schemas/Occasion' },
          description: 'Envie repetindo o campo `occasion` no multipart (ou um único valor).',
        },
        pair: {
          type: 'boolean',
          default: false,
          description: 'No multipart, envie `"true"` ou `"false"`. `false` exige medidas `UNICO`; `true` exige `FEMININO` e `MASCULINO`.',
        },
        engravingAvailable: {
          type: 'boolean',
          default: false,
          description: 'No multipart, envie `"true"` ou `"false"`.',
        },
        sizes: {
          type: 'string',
          description:
            'Campo texto com JSON array de medidas: `[{"type":"UNICO|FEMININO|MASCULINO","size":numero,"stock":inteiro}]`. ' +
            'Mínimo 1 medida. Não pode repetir `(type, size)`. `stock` deve ser inteiro >= 0.',
          example: '[{"type":"FEMININO","size":16,"stock":5},{"type":"MASCULINO","size":20,"stock":4}]',
        },
        positions: {
          type: 'string',
          description:
            'Campo texto com JSON array de posições (inteiros de 0 a 2, únicos), pareadas por índice com os arquivos em `files`. ' +
            'Ex.: `[0,2]`. A quantidade de posições deve ser igual à quantidade de arquivos.',
          example: '[0]',
        },
        files: {
          type: 'array',
          maxItems: 3,
          items: { type: 'string', format: 'binary' },
          description:
            'Até 3 imagens por requisição (até 5 MB cada), tipos `image/jpeg`, `image/png` ou `image/webp`. ' +
            'Cada arquivo ocupa a posição correspondente em `positions`.',
        },
      },
    },
    UpdateProductRequest: {
      type: 'object',
      description:
        'Todos os campos são opcionais, mas a requisição deve enviar ao menos um campo reconhecido (incluindo `removePositions`). ' +
        'Sem defaults em campos omitidos.',
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 150 },
        slug: {
          type: 'string',
          minLength: 2,
          maxLength: 180,
          pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
        },
        sku: {
          type: 'string',
          maxLength: 100,
          nullable: true,
          description: 'String vazia é tratada como `null`.',
        },
        description: { type: 'string', minLength: 1, maxLength: 5000 },
        price: { type: 'number', exclusiveMinimum: true, minimum: 0, maximum: 99999999.99 },
        material: { $ref: '#/components/schemas/Material' },
        occasion: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          uniqueItems: true,
          items: { $ref: '#/components/schemas/Occasion' },
        },
        pair: { type: 'boolean', description: 'No multipart, envie `"true"` ou `"false"`.' },
        engravingAvailable: { type: 'boolean', description: 'No multipart, envie `"true"` ou `"false"`.' },
        active: { type: 'boolean', description: 'Ativa ou desativa o produto no catálogo.' },
        sizes: {
          type: 'string',
          description:
            'Campo texto com JSON array de medidas. Sincroniza por `(type, size)`: atualiza `stock` das existentes, cria novas e remove as ausentes. ' +
            'Medida vinculada a pedido não pode ser removida.',
          example: '[{"type":"FEMININO","size":16,"stock":7},{"type":"MASCULINO","size":20,"stock":4}]',
        },
        positions: {
          type: 'string',
          description:
            'Campo texto com JSON array de posições (0 a 2) pareado por índice com `files`. Posição ocupada é substituída; vazia é adicionada; posições não citadas ficam intactas.',
          example: '[0]',
        },
        removePositions: {
          type: 'string',
          description:
            'Campo texto com JSON array de posições (0 a 2) a remover. Não pode repetir posição usada em `positions` na mesma requisição.',
          example: '[1]',
        },
        files: {
          type: 'array',
          maxItems: 3,
          items: { type: 'string', format: 'binary' },
          description: 'Até 3 imagens (até 5 MB cada), tipos `image/jpeg`, `image/png` ou `image/webp`.',
        },
      },
    },
    WebhookPayload: {
      type: 'object',
      properties: {
        action: { type: 'string', example: 'payment.updated' },
        type: { type: 'string', example: 'payment' },
        data: {
          type: 'object',
          properties: {
            id: { type: 'string', example: '1234567890' },
          },
        },
      },
      example: {
        action: 'payment.updated',
        type: 'payment',
        data: { id: '1234567890' },
      },
    },
  },
};
