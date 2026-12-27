import os from 'node:os';

// Garante que o .env local (banco de desenvolvimento/Supabase) nunca seja lido
// durante os testes. Todas as variaveis exigidas por src/config/env.js sao
// definidas explicitamente abaixo com valores de teste.
process.env.DOTENV_CONFIG_PATH = os.devNull;

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.ACCESS_TOKEN_TTL_MINUTES = '15';
process.env.REFRESH_TOKEN_TTL_DAYS = '30';
process.env.SUPABASE_CONNECTION_STRING = 'postgresql://test:test@localhost:5432/unused';
process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.MERCADO_PAGO_ACCESS_TOKEN = 'TEST-mercado-pago-access-token';
process.env.MERCADO_PAGO_WEBHOOK_SECRET = 'test-mercado-pago-webhook-secret';
process.env.BACKEND_PUBLIC_URL = 'http://localhost:3000';
process.env.ORDER_TIMEOUT_JOB_SCHEDULE = '*/10 * * * *';

delete process.env.COOKIE_DOMAIN;
