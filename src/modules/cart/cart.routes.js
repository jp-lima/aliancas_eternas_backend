import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireJson } from '../../middlewares/json.js';
import { requireTrustedOrigin } from '../../middlewares/origin.js';
import { validateBody, validateParams } from '../../middlewares/validate.js';
import * as controller from './cart.controller.js';
import {
  addCartItemSchema,
  cartItemParamsSchema,
  updateCartItemSchema,
} from './cart.schemas.js';

export const cartRouter = Router();

cartRouter.use(requireTrustedOrigin, requireAuth);

cartRouter.get('/', controller.getCart);
cartRouter.post('/items', requireJson, validateBody(addCartItemSchema), controller.addItem);
cartRouter.patch(
  '/items/:productId',
  validateParams(cartItemParamsSchema),
  requireJson,
  validateBody(updateCartItemSchema),
  controller.updateItem,
);
cartRouter.delete(
  '/items/:productId',
  validateParams(cartItemParamsSchema),
  controller.removeItem,
);
cartRouter.delete('/', controller.clearCart);
