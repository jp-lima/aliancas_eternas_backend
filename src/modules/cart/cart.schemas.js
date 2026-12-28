import { z } from '../../config/zod.js';

export const addCartItemSchema = z.object({
  productId: z.uuid(),
  quantity: z.number().int().min(1),
  sizeId: z.uuid().optional(),
  femaleSizeId: z.uuid().optional(),
  maleSizeId: z.uuid().optional(),
});

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(1),
});

export const cartItemParamsSchema = z.object({
  itemId: z.uuid(),
});
