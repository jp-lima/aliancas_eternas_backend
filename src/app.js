import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { ZodError } from 'zod';
import { env } from './config/env.js';
import { docsRouter } from './docs/docs.routes.js';
import { prisma } from './lib/prisma.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { adminOrderRouter } from './modules/orders/admin-order.routes.js';
import { checkoutRouter, orderRouter } from './modules/orders/order.routes.js';
import { adminProductRouter } from './modules/products/product.routes.js';
import { webhookRouter } from './modules/webhooks/webhook.routes.js';

export const app = express();

if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
app.use(cookieParser());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/health/db', async (req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: 'ok', database: 'connected' });
});

app.use('/auth', authRouter);
app.use('/catalog', catalogRouter);
app.use('/cart', cartRouter);
app.use('/checkout', checkoutRouter);
app.use('/orders', orderRouter);
app.use('/admin/orders', adminOrderRouter);
app.use('/admin/products', adminProductRouter);
app.use('/webhooks', webhookRouter);
app.use('/docs', docsRouter);

app.use((req, res) => {
  res.status(404).json({ error: 'Não encontrado' });
});

app.use((err, req, res, next) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Erro de validação', issues: err.issues });
  }

  const status = err.status ?? 500;

  if (status >= 500) {
    console.error(err);
  }

  res.status(status).json({
    error: status >= 500 ? 'Erro interno do servidor' : (err.message ?? 'Falha na requisição'),
  });
});
