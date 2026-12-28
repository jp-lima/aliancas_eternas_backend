import { z } from '../../config/zod.js';

export const ORDER_STATUSES = [
  'PEDIDO',
  'N_PAGO',
  'PAGO',
  'ENVIADO',
  'ENTREGUE',
  'CANCELADO',
  'REEMBOLSADO',
];

export const orderStatusSchema = z.enum(ORDER_STATUSES);

const engravingTextSchema = z.string().max(14).nullable().optional();

const checkoutItemSchema = z
  .object({
    cartItemId: z.uuid(),
    materialChoice: z.enum(['PRATA_925', 'PRATA_950']).optional(),
    engraving: z.boolean().default(false),
    engravingMale: engravingTextSchema,
    engravingFemale: engravingTextSchema,
  })
  .superRefine((item, ctx) => {
    if (!item.engraving) return;

    if (!item.engravingMale) {
      ctx.addIssue({
        code: 'custom',
        path: ['engravingMale'],
        message: 'Gravação masculina é obrigatória quando engraving é verdadeiro',
      });
    }

    if (!item.engravingFemale) {
      ctx.addIssue({
        code: 'custom',
        path: ['engravingFemale'],
        message: 'Gravação feminina é obrigatória quando engraving é verdadeiro',
      });
    }
  });

export const checkoutSchema = z.object({
  address: z.string().min(1).max(200),
  city: z.string().min(1).max(100),
  state: z.string().regex(/^[A-Za-z]{2}$/, 'Estado deve ter 2 letras'),
  zipCode: z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido'),
  complement: z.string().max(200).optional(),
  items: z.array(checkoutItemSchema).min(1),
});

export const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: orderStatusSchema.optional(),
});

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, 'Data inválida');

export const adminListOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: orderStatusSchema.optional(),
  userId: z.uuid().optional(),
  createdFrom: isoDateSchema.optional(),
  createdTo: isoDateSchema.optional(),
});

export const orderIdParamSchema = z.object({
  id: z.uuid(),
});

export const updateOrderStatusSchema = z.object({
  status: orderStatusSchema,
});
