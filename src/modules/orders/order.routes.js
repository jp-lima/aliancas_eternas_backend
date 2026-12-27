import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireJson } from '../../middlewares/json.js';
import { requireTrustedOrigin } from '../../middlewares/origin.js';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../../middlewares/validate.js';
import * as controller from './order.controller.js';
import {
  checkoutSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
} from './order.schemas.js';

export const checkoutRouter = Router();

checkoutRouter.post(
  '/',
  requireTrustedOrigin,
  requireAuth,
  requireJson,
  validateBody(checkoutSchema),
  controller.checkout,
);

export const orderRouter = Router();

orderRouter.use(requireAuth);
orderRouter.get('/', validateQuery(listOrdersQuerySchema), controller.list);
orderRouter.get(
  '/:id',
  validateParams(orderIdParamSchema),
  controller.getOne,
);
