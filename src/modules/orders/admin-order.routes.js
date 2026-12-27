import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.js';
import { requireJson } from '../../middlewares/json.js';
import { requireTrustedOrigin } from '../../middlewares/origin.js';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../../middlewares/validate.js';
import * as controller from './admin-order.controller.js';
import {
  adminListOrdersQuerySchema,
  orderIdParamSchema,
  updateOrderStatusSchema,
} from './order.schemas.js';

export const adminOrderRouter = Router();

adminOrderRouter.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'));

adminOrderRouter.get(
  '/',
  validateQuery(adminListOrdersQuerySchema),
  controller.list,
);

adminOrderRouter.get(
  '/:id',
  validateParams(orderIdParamSchema),
  controller.getOne,
);

adminOrderRouter.patch(
  '/:id/status',
  requireJson,
  validateParams(orderIdParamSchema),
  validateBody(updateOrderStatusSchema),
  controller.updateStatus,
);
