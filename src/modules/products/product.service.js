import { randomUUID } from "node:crypto";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { productInclude, toPublicProduct } from "../../utils/public-product.js";
import { slugify } from "../../utils/slug.js";
import {
  deleteStoredMedia,
  deleteUploadedPaths,
  uploadProductFiles,
} from "./product-media.service.js";

function formatDecimalInput(value) {
  return Number(value).toFixed(2);
}

function isUniqueConstraintError(err) {
  return err?.code === "P2002";
}

function isRecordNotFoundError(err) {
  return err?.code === "P2025";
}

function isSlugUniqueError(err) {
  const target = err?.meta?.target;
  const targets = Array.isArray(target)
    ? target.map(String)
    : typeof target === "string"
      ? [target]
      : [];
  if (targets.length === 0) return true;
  return targets.some((item) => item.toLowerCase().includes("slug"));
}

function buildSlugBase(name) {
  const base = slugify(name);
  if (base.length < 2) return "produto";
  return base.slice(0, 180);
}

function buildSlugWithAttempt(base, attempt) {
  if (attempt === 0) return base;
  const suffix = `-${attempt + 1}`;
  return `${base.slice(0, 180 - suffix.length)}${suffix}`;
}

function buildSizeRows(sizes = []) {
  return sizes.map((item) => ({
    type: item.type,
    size: formatDecimalInput(item.size),
    stock: item.stock,
  }));
}

function sizeRowKey(row) {
  return `${row.type}:${formatDecimalInput(row.size)}`;
}

function validateSizesForPair(pair, sizes = []) {
  if (!pair) {
    if (sizes.some((item) => item.type !== 'UNICO')) {
      throw new HttpError(400, 'Produto solitário aceita apenas medidas do tipo UNICO');
    }
    return;
  }

  if (sizes.some((item) => item.type === 'UNICO')) {
    throw new HttpError(400, 'Produto par aceita apenas medidas FEMININO e MASCULINO');
  }

  const types = new Set(sizes.map((item) => item.type));

  if (!types.has('FEMININO') || !types.has('MASCULINO')) {
    throw new HttpError(
      400,
      'Produto par exige ao menos uma medida FEMININO e uma MASCULINO',
    );
  }
}

function buildCreateData(input, productId, slug, mediaCreate) {
  return {
    id: productId,
    name: input.name,
    slug,
    sku: input.sku ?? null,
    description: input.description,
    price: formatDecimalInput(input.price),
    material: input.material,
    occasion: input.occasion,
    pair: input.pair ?? false,
    engravingAvailable: input.engravingAvailable ?? false,
    sizes: { create: buildSizeRows(input.sizes) },
    ...(mediaCreate.length > 0 ? { media: { create: mediaCreate } } : {}),
  };
}

function buildUpdateData(input) {
  const { positions, removePositions, sizes, ...fields } = input;
  const data = {};

  if (fields.name !== undefined) data.name = fields.name;
  if (fields.slug !== undefined) data.slug = fields.slug;
  if (fields.sku !== undefined) data.sku = fields.sku;
  if (fields.description !== undefined) data.description = fields.description;
  if (fields.price !== undefined) data.price = formatDecimalInput(fields.price);
  if (fields.material !== undefined) data.material = fields.material;
  if (fields.occasion !== undefined) data.occasion = fields.occasion;
  if (fields.pair !== undefined) data.pair = fields.pair;
  if (fields.engravingAvailable !== undefined)
    data.engravingAvailable = fields.engravingAvailable;
  if (fields.active !== undefined) data.active = fields.active;

  return data;
}

async function syncProductSizes(tx, productId, sizes) {
  const desiredRows = buildSizeRows(sizes);
  const existingRows = await tx.productSize.findMany({
    where: { productId },
    select: { id: true, type: true, size: true },
  });

  const existingByKey = new Map(
    existingRows.map((row) => [sizeRowKey(row), row]),
  );
  const desiredKeys = new Set(desiredRows.map(sizeRowKey));

  for (const row of desiredRows) {
    const existing = existingByKey.get(sizeRowKey(row));

    if (existing) {
      await tx.productSize.update({
        where: { id: existing.id },
        data: { stock: row.stock },
      });
    } else {
      await tx.productSize.create({
        data: {
          productId,
          type: row.type,
          size: row.size,
          stock: row.stock,
        },
      });
    }
  }

  const idsToDelete = existingRows
    .filter((row) => !desiredKeys.has(sizeRowKey(row)))
    .map((row) => row.id);

  if (idsToDelete.length > 0) {
    const linkedOrderSizes = await tx.orderItemSize.count({
      where: { productSizeId: { in: idsToDelete } },
    });

    if (linkedOrderSizes > 0) {
      throw new HttpError(409, 'Medida vinculada a pedido não pode ser removida');
    }

    const cartLinks = await tx.cartItemSize.findMany({
      where: { productSizeId: { in: idsToDelete } },
      select: { cartItemId: true },
    });
    const cartItemIds = [...new Set(cartLinks.map((link) => link.cartItemId))];

    if (cartItemIds.length > 0) {
      await tx.cartItem.deleteMany({ where: { id: { in: cartItemIds } } });
    }

    await tx.productSize.deleteMany({ where: { id: { in: idsToDelete } } });
  }
}

export async function listProducts({
  page = 1,
  limit = 20,
  search,
  material,
  occasion,
  active,
}) {
  const where = {
    ...(active !== undefined ? { active } : {}),
    ...(material ? { material } : {}),
    ...(occasion ? { occasion: { has: occasion } } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { slug: { contains: search, mode: "insensitive" } },
            { sku: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [products, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.product.count({ where }),
  ]);

  return {
    data: products.map(toPublicProduct),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getProductById(id) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: productInclude,
  });

  if (!product) {
    throw new HttpError(404, "Produto não encontrado");
  }

  return toPublicProduct(product);
}

export async function createProduct(
  input,
  { files = [], positions = [] } = {},
) {
  if (files.length !== positions.length) {
    throw new HttpError(
      400,
      "Quantidade de positions diferente da quantidade de files",
    );
  }

  const pair = input.pair ?? false;
  validateSizesForPair(pair, input.sizes);

  const productId = randomUUID();
  const uploaded = await uploadProductFiles(productId, files);
  const uploadedPaths = uploaded.map((item) => item.path);
  const mediaCreate = uploaded.map((item, index) => ({
    position: positions[index],
    imageUrl: item.imageUrl,
  }));

  const manualSlug = input.slug !== undefined;
  const baseSlug = manualSlug ? input.slug : buildSlugBase(input.name);
  const maxAttempts = manualSlug ? 1 : 20;

  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const slug = buildSlugWithAttempt(baseSlug, attempt);

      try {
        const product = await prisma.product.create({
          data: buildCreateData(input, productId, slug, mediaCreate),
          include: productInclude,
        });
        return toPublicProduct(product);
      } catch (err) {
        if (!isUniqueConstraintError(err) || !isSlugUniqueError(err)) {
          throw err;
        }
        if (manualSlug) {
          throw new HttpError(409, "Slug já está em uso");
        }
      }
    }

    throw new HttpError(409, "Slug já está em uso");
  } catch (err) {
    await deleteUploadedPaths(uploadedPaths);
    throw err;
  }
}

export async function updateProduct(
  id,
  input,
  { files = [], positions = [], removePositions = [] } = {},
) {
  if (files.length !== positions.length) {
    throw new HttpError(
      400,
      "Quantidade de positions diferente da quantidade de files",
    );
  }

  const existing = await prisma.product.findUnique({
    where: { id },
    select: {
      id: true,
      pair: true,
      sizes: { select: { type: true, size: true } },
    },
  });

  if (!existing) {
    throw new HttpError(404, "Produto não encontrado");
  }

  if (input.slug !== undefined) {
    const slugTaken = await prisma.product.findFirst({
      where: { slug: input.slug, id: { not: id } },
      select: { id: true },
    });

    if (slugTaken) {
      throw new HttpError(409, "Slug já está em uso");
    }
  }

  const effectivePair = input.pair !== undefined ? input.pair : existing.pair;

  if (input.sizes !== undefined) {
    validateSizesForPair(effectivePair, input.sizes);
  } else if (input.pair !== undefined) {
    validateSizesForPair(effectivePair, existing.sizes);
  }

  const uploaded = await uploadProductFiles(id, files);
  const uploadedPaths = uploaded.map((item) => item.path);
  const newMediaItems = uploaded.map((item, index) => ({
    position: positions[index],
    imageUrl: item.imageUrl,
  }));
  const productData = buildUpdateData(input);
  const oldImageUrls = [];

  try {
    await prisma.$transaction(async (tx) => {
      if (Object.keys(productData).length > 0) {
        try {
          await tx.product.update({ where: { id }, data: productData });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            throw new HttpError(409, "Slug já está em uso");
          }
          if (isRecordNotFoundError(err)) {
            throw new HttpError(404, "Produto não encontrado");
          }
          throw err;
        }
      }

      if (input.sizes !== undefined) {
        await syncProductSizes(tx, id, input.sizes);
      }

      for (const newMedia of newMediaItems) {
        const existingMedia = await tx.productMedia.findUnique({
          where: {
            productId_position: { productId: id, position: newMedia.position },
          },
        });

        if (existingMedia) {
          try {
            await tx.productMedia.delete({ where: { id: existingMedia.id } });
          } catch (err) {
            if (isRecordNotFoundError(err)) {
              throw new HttpError(
                409,
                "Conflito ao atualizar mídia, tente novamente",
              );
            }
            throw err;
          }
          oldImageUrls.push(existingMedia.imageUrl);
        }

        try {
          await tx.productMedia.create({
            data: {
              productId: id,
              position: newMedia.position,
              imageUrl: newMedia.imageUrl,
            },
          });
        } catch (err) {
          if (isUniqueConstraintError(err) || isRecordNotFoundError(err)) {
            throw new HttpError(
              409,
              "Conflito ao atualizar mídia, tente novamente",
            );
          }
          throw err;
        }
      }

      for (const position of removePositions) {
        const existingMedia = await tx.productMedia.findUnique({
          where: {
            productId_position: { productId: id, position },
          },
        });

        if (!existingMedia) continue;

        try {
          await tx.productMedia.delete({ where: { id: existingMedia.id } });
        } catch (err) {
          if (isRecordNotFoundError(err)) {
            throw new HttpError(
              409,
              "Conflito ao atualizar mídia, tente novamente",
            );
          }
          throw err;
        }
        oldImageUrls.push(existingMedia.imageUrl);
      }
    });
  } catch (err) {
    await deleteUploadedPaths(uploadedPaths);
    if (isUniqueConstraintError(err)) {
      throw new HttpError(409, "Medida já cadastrada");
    }
    if (err?.code === "P2003") {
      throw new HttpError(409, "Medida vinculada a pedido não pode ser removida");
    }
    throw err;
  }

  await deleteStoredMedia(oldImageUrls);

  const product = await prisma.product.findUnique({
    where: { id },
    include: productInclude,
  });

  if (!product) {
    throw new HttpError(404, "Produto não encontrado");
  }

  return toPublicProduct(product);
}

export async function deleteProduct(id) {
  const existing = await prisma.product.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!existing) {
    throw new HttpError(404, "Produto não encontrado");
  }

  await prisma.product.delete({
    where: { id },
  });
}
