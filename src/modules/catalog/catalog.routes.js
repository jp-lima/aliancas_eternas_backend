import { Router } from 'express';
import { validateParams, validateQuery } from '../../middlewares/validate.js';
import * as controller from './catalog.controller.js';
import { catalogSlugParamSchema, listCatalogQuerySchema } from './catalog.schemas.js';

export const catalogRouter = Router();

catalogRouter.get('/', validateQuery(listCatalogQuerySchema), controller.list);
catalogRouter.get('/:slug', validateParams(catalogSlugParamSchema), controller.getOne);
