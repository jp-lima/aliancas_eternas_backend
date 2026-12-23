import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.js';
import { requireTrustedOrigin } from '../../middlewares/origin.js';
import { requireMultipart, uploadImages } from '../../middlewares/upload.js';
import { validateBody, validateParams, validateQuery } from '../../middlewares/validate.js';
import * as controller from './product.controller.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from './product.schemas.js';

export const adminProductRouter = Router();

adminProductRouter.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'));

adminProductRouter.get('/', validateQuery(listProductsQuerySchema), controller.list);
adminProductRouter.get('/:id', validateParams(productIdParamSchema), controller.getOne);
adminProductRouter.post(
  '/',
  requireMultipart,
  uploadImages,
  validateBody(createProductSchema),
  controller.create,
);
adminProductRouter.patch(
  '/:id',
  validateParams(productIdParamSchema),
  requireMultipart,
  uploadImages,
  validateBody(updateProductSchema),
  controller.update,
);
adminProductRouter.delete('/:id', validateParams(productIdParamSchema), controller.remove);
