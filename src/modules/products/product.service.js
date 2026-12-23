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
    size: formatDecimalInput(input.size),
    stock: input.stock ?? 0,
    weight: formatDecimalInput(input.weight),
    engravingAvailable: input.engravingAvailable ?? false,
    ...(mediaCreate.length > 0 ? { media: { create: mediaCreate } } : {}),
  };
}

function buildUpdateData(input) {
  const { positions, removePositions, ...fields } = input;
  const data = {};

  if (fields.name !== undefined) data.name = fields.name;
  if (fields.slug !== undefined) data.slug = fields.slug;
  if (fields.sku !== undefined) data.sku = fields.sku;
  if (fields.description !== undefined) data.description = fields.description;
  if (fields.price !== undefined) data.price = formatDecimalInput(fields.price);
  if (fields.material !== undefined) data.material = fields.material;
  if (fields.occasion !== undefined) data.occasion = fields.occasion;
  if (fields.size !== undefined) data.size = formatDecimalInput(fields.size);
  if (fields.stock !== undefined) data.stock = fields.stock;
  if (fields.weight !== undefined)
    data.weight = formatDecimalInput(fields.weight);
  if (fields.engravingAvailable !== undefined)
    data.engravingAvailable = fields.engravingAvailable;
  if (fields.active !== undefined) data.active = fields.active;

  return data;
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
    select: { id: true },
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
