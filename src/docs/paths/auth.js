import { errorResponse, jsonResponse, ref } from '../helpers.js';

const userResponse = (description, example) =>
  jsonResponse(description, {
    type: 'object',
    required: ['user'],
    properties: { user: ref('User') },
  }, example);

const userExample = {
  user: {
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
};

const setCookieHeader = {
  'Set-Cookie': {
    description:
      'Define os cookies httpOnly de sessão: `access_token` (path `/`, JWT de 15 min por padrão) e `refresh_token` (path `/auth`, token opaco de 30 dias por padrão).',
    schema: { type: 'string' },
    example:
      'access_token=eyJhbGciOiJIUzI1NiIs...; Path=/; HttpOnly; SameSite=Lax\nrefresh_token=9a8b7c6d...; Path=/auth; HttpOnly; SameSite=Lax',
  },
};

export const authPaths = {
  '/auth/register': {
    post: {
      tags: ['Autenticação'],
      summary: 'Cadastra um novo usuário',
      description:
        'Cria o usuário, inicia uma sessão e define os cookies `access_token` e `refresh_token`. ' +
        'A rota aplica verificação de origem confiável e rate limit de 20 requisições por 15 minutos por IP.',
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('RegisterRequest'),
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
        },
      },
      responses: {
        201: {
          ...userResponse('Usuário cadastrado e autenticado.', userExample),
          headers: setCookieHeader,
        },
        400: { $ref: '#/components/responses/ValidationError' },
        409: errorResponse('Email já cadastrado.', 'Email já está em uso'),
        429: { $ref: '#/components/responses/TooManyRequests' },
      },
    },
  },
  '/auth/login': {
    post: {
      tags: ['Autenticação'],
      summary: 'Faz login',
      description:
        'Valida email e senha e define os cookies `access_token` e `refresh_token`. ' +
        'Rate limit de 20 requisições por 15 minutos por IP.',
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('LoginRequest'),
            example: { email: 'joao@example.com', password: 'senhaForte123' },
          },
        },
      },
      responses: {
        200: {
          ...userResponse('Login realizado com sucesso.', userExample),
          headers: setCookieHeader,
        },
        400: { $ref: '#/components/responses/ValidationError' },
        401: errorResponse('Email ou senha inválidos.', 'Email ou senha inválidos'),
        429: { $ref: '#/components/responses/TooManyRequests' },
      },
    },
  },
  '/auth/refresh': {
    post: {
      tags: ['Autenticação'],
      summary: 'Renova a sessão',
      description:
        'Lê o cookie `refresh_token`, rotaciona o token (revoga o atual e cria um novo) e redefine os cookies de sessão. ' +
        'Reutilizar um token já revogado revoga todos os refresh tokens do usuário. Sem cookie, retorna `401 "Não autorizado"`; ' +
        'token inválido/expirado/reutilizado retorna `401 "Token de atualização inválido"`. Em ambos os erros os cookies são limpos. ' +
        'Rate limit de 60 requisições por 15 minutos por IP.',
      security: [],
      responses: {
        200: {
          ...userResponse('Tokens rotacionados.', userExample),
          headers: setCookieHeader,
        },
        401: errorResponse('Cookie ausente, token inválido, expirado ou reutilizado.', 'Não autorizado'),
        429: { $ref: '#/components/responses/TooManyRequests' },
      },
    },
  },
  '/auth/logout': {
    post: {
      tags: ['Autenticação'],
      summary: 'Encerra a sessão',
      description:
        'Revoga o refresh token atual (se existir) e limpa os cookies de sessão. É idempotente: sempre retorna `204`.',
      security: [],
      responses: {
        204: { description: 'Sessão encerrada (ou já inexistente).' },
      },
    },
  },
  '/auth/me': {
    get: {
      tags: ['Autenticação'],
      summary: 'Retorna o usuário autenticado',
      security: [{ cookieAuth: [] }],
      responses: {
        200: userResponse('Usuário autenticado.', userExample),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
};
