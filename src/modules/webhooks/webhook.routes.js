import { Router } from 'express';
import { handleMercadoPagoWebhook } from './webhook.controller.js';

export const webhookRouter = Router();

webhookRouter.post('/mercado-pago', handleMercadoPagoWebhook);
