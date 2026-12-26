import { z } from '../../config/zod.js';
import {
  occasionSchema,
  productMaterialSchema,
  slugSchema,
} from '../products/product.schemas.js';

export const listCatalogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).max(100).optional(),
  material: productMaterialSchema.optional(),
  occasion: occasionSchema.optional(),
});

export const catalogSlugParamSchema = z.object({
  slug: slugSchema,
});
