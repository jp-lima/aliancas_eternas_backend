import { errorResponse, jsonResponse } from '../helpers.js';

export const healthPaths = {
  '/health': {
    get: {
      tags: ['Saúde'],
      summary: 'Verifica se a API está no ar',
      description: 'Não acessa o banco de dados.',
      responses: {
        200: jsonResponse('API disponível.', {
          type: 'object',
          properties: { status: { type: 'string', example: 'ok' } },
        }, { status: 'ok' }),
      },
    },
  },
  '/health/db': {
    get: {
      tags: ['Saúde'],
      summary: 'Verifica a conexão com o banco',
      description: 'Executa `SELECT 1` no banco configurado.',
      responses: {
        200: jsonResponse('Banco conectado.', {
          type: 'object',
          properties: {
            status: { type: 'string', example: 'ok' },
            database: { type: 'string', example: 'connected' },
          },
        }, { status: 'ok', database: 'connected' }),
        500: errorResponse('Falha ao consultar o banco.', 'Erro interno do servidor'),
      },
    },
  },
};
