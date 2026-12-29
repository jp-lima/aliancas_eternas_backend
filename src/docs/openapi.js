import { components } from './components.js';
import { adminOrderPaths } from './paths/admin-orders.js';
import { adminProductPaths } from './paths/admin-products.js';
import { authPaths } from './paths/auth.js';
import { cartPaths } from './paths/cart.js';
import { catalogPaths } from './paths/catalog.js';
import { healthPaths } from './paths/health.js';
import { orderPaths } from './paths/orders.js';
import { webhookPaths } from './paths/webhooks.js';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Alianças Eternas API',
    version: '0.1.0',
    description:
      'API REST do e-commerce Alianças Eternas.\n\n' +
      '### Autenticação\n' +
      'A autenticação é feita por cookies httpOnly: `access_token` (JWT HS256, path `/`, 15 min por padrão) e ' +
      '`refresh_token` (token opaco, path `/auth`, 30 dias por padrão). Faça login por `POST /auth/login` ou cadastro por ' +
      '`POST /auth/register` no próprio Swagger UI (mesma origem) para que os cookies sejam enviados nas requisições. ' +
      'Rotas de mutação autenticadas por cookie verificam Origin/Referer confiável (origem do `FRONTEND_URL` ou do próprio host da API).\n\n' +
      '### Formatos\n' +
      'Valores monetários e medidas são retornados como strings com 2 casas decimais (ex.: `"349.90"`, `"16.00"`). ' +
      'Erros são JSON no formato `{ "error": "mensagem" }`. Erros de validação Zod retornam ' +
      '`400 { "error": "Erro de validação", "issues": [...] }`. Erros internos (`>= 500`) têm a mensagem ocultada como ' +
      '`"Erro interno do servidor"`, exceto quando o próprio controller responde diretamente.\n\n' +
      '### Paginação\n' +
      'Listagens paginadas aceitam `page` (>= 1, padrão 1) e `limit` (1–100, padrão 20) e retornam ' +
      '`{ data, meta: { page, limit, total, totalPages } }`.\n\n' +
      '### Rate limit\n' +
      '`POST /auth/register` e `POST /auth/login`: 20 requisições por 15 minutos por IP. ' +
      '`POST /auth/refresh`: 60 requisições por 15 minutos por IP. Excedente retorna `429 { "error": "Muitas requisições" }`.',
  },
  servers: [
    { url: '/', description: 'Mesma origem da API (recomendado no Swagger UI)' },
    { url: 'http://localhost:3000', description: 'Desenvolvimento local' },
  ],
  tags: [
    { name: 'Saúde', description: 'Verificação de disponibilidade da API e do banco.' },
    { name: 'Autenticação', description: 'Cadastro, login, refresh, logout e usuário autenticado.' },
    { name: 'Catálogo', description: 'Consulta pública de produtos ativos.' },
    { name: 'Carrinho', description: 'Carrinho do usuário autenticado.' },
    { name: 'Checkout', description: 'Criação de pedido e preferência do Mercado Pago.' },
    { name: 'Pedidos', description: 'Consulta de pedidos pelo cliente.' },
    { name: 'Admin - Pedidos', description: 'Consulta e alteração de status de pedidos (ADMIN).' },
    { name: 'Admin - Produtos', description: 'CRUD de produtos e mídia (ADMIN).' },
    { name: 'Webhooks', description: 'Notificações externas do Mercado Pago.' },
  ],
  components,
  paths: {
    ...healthPaths,
    ...authPaths,
    ...catalogPaths,
    ...cartPaths,
    ...orderPaths,
    ...adminOrderPaths,
    ...adminProductPaths,
    ...webhookPaths,
  },
};
