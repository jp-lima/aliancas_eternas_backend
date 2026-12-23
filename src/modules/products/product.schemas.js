import { z } from '../../config/zod.js';
import { HttpError } from '../../lib/http-error.js';

export const productMaterialSchema = z.enum([
  'PRATA',
  'MOEDA_ANTIGA_BANHO_OURO_18K',
  'ACO_INOXIDAVEL',
]);

export const occasionSchema = z.enum([
  'CASAMENTO',
  'NAMORO',
  'NOIVADO',
  'FORMATURA',
  'BODAS',
]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .min(2)
  .max(180);

function toFormNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return Number.NaN;
    return Number(trimmed);
  }
  return value;
}

function toFormInt(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
    return Number.NaN;
  }
  return value;
}

function toFormBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function toFormArray(value) {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : [value];
}

function toNullableSku(value) {
  if (value === undefined || value === null) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  return value;
}

function numberField(schema) {
  return z.preprocess(toFormNumber, schema);
}

function intField(schema) {
  return z.preprocess(toFormInt, schema);
}

function booleanField() {
  return z.preprocess(toFormBoolean, z.boolean());
}

function arrayField(itemSchema, { min, max, uniqueMessage } = {}) {
  let arraySchema = z.array(itemSchema);
  if (min !== undefined) arraySchema = arraySchema.min(min);
  if (max !== undefined) arraySchema = arraySchema.max(max);
  if (uniqueMessage) {
    arraySchema = arraySchema.refine(
      (values) => new Set(values).size === values.length,
      { message: uniqueMessage },
    );
  }
  return z.preprocess(toFormArray, arraySchema);
}

function jsonArrayField(itemSchema, { max, uniqueMessage } = {}) {
  let arraySchema = z.array(itemSchema);
  if (max !== undefined) arraySchema = arraySchema.max(max);
  if (uniqueMessage) {
    arraySchema = arraySchema.refine(
      (values) => new Set(values).size === values.length,
      { message: uniqueMessage },
    );
  }

  return z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }, arraySchema);
}

function skuField() {
  return z.preprocess(toNullableSku, z.string().min(1).max(100).nullable());
}

const positionItemSchema = intField(z.number().int().min(0).max(2));

const positionsField = jsonArrayField(positionItemSchema, {
  uniqueMessage: 'Posição de mídia duplicada',
}).optional();

const removePositionsField = jsonArrayField(positionItemSchema, {
  uniqueMessage: 'Posição de mídia duplicada',
}).optional();

const baseProductFields = {
  name: z.string().trim().min(2).max(150),
  slug: slugSchema,
  sku: skuField(),
  description: z.string().trim().min(1).max(5000),
  price: numberField(z.number().finite().positive().max(99999999.99)),
  material: productMaterialSchema,
  occasion: arrayField(occasionSchema, {
    min: 1,
    max: 5,
    uniqueMessage: 'Ocasiões duplicadas',
  }),
  size: numberField(z.number().finite().positive().max(999.99)),
  stock: intField(z.number().int().min(0)),
  weight: numberField(z.number().finite().positive().max(99999999.99)),
  engravingAvailable: booleanField(),
};

export const createProductSchema = z.object({
  name: baseProductFields.name,
  slug: baseProductFields.slug.optional(),
  sku: baseProductFields.sku.optional(),
  description: baseProductFields.description,
  price: baseProductFields.price,
  material: baseProductFields.material,
  occasion: baseProductFields.occasion,
  size: baseProductFields.size,
  stock: baseProductFields.stock.default(0),
  weight: baseProductFields.weight,
  engravingAvailable: baseProductFields.engravingAvailable.default(false),
  positions: positionsField,
});

export const updateProductSchema = z
  .object({
    name: baseProductFields.name.optional(),
    slug: baseProductFields.slug.optional(),
    sku: baseProductFields.sku.optional(),
    description: baseProductFields.description.optional(),
    price: baseProductFields.price.optional(),
    material: baseProductFields.material.optional(),
    occasion: baseProductFields.occasion.optional(),
    size: baseProductFields.size.optional(),
    stock: baseProductFields.stock.optional(),
    weight: baseProductFields.weight.optional(),
    engravingAvailable: baseProductFields.engravingAvailable.optional(),
    active: booleanField().optional(),
    positions: positionsField,
    removePositions: removePositionsField,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nenhum campo para atualizar',
  });

export const listProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).max(100).optional(),
  material: productMaterialSchema.optional(),
  occasion: occasionSchema.optional(),
  active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const productIdParamSchema = z.object({
  id: z.uuid(),
});

export function parseMediaRequest(req) {
  const files = Array.isArray(req.files) ? req.files : [];
  const positions = req.body?.positions;
  const removePositions = req.body?.removePositions;

  if (files.length > 0) {
    if (!Array.isArray(positions) || positions.length !== files.length) {
      throw new HttpError(400, 'Quantidade de positions diferente da quantidade de files');
    }
  } else if (positions !== undefined && positions.length > 0) {
    throw new HttpError(400, 'Quantidade de positions diferente da quantidade de files');
  }

  if (positions && removePositions) {
    const removed = new Set(removePositions);
    if (positions.some((position) => removed.has(position))) {
      throw new HttpError(
        400,
        'Posição não pode ser removida e substituída na mesma requisição',
      );
    }
  }

  return {
    files,
    positions: positions ?? [],
    removePositions: removePositions ?? [],
  };
}
