import { HttpError } from '../../lib/http-error.js';
import { prisma } from '../../lib/prisma.js';
import { productInclude, toCatalogProduct } from '../../utils/public-product.js';

export async function listCatalogProducts({
  page = 1,
  limit = 20,
  search,
  material,
  occasion,
}) {
  const where = {
    active: true,
    ...(material ? { material } : {}),
    ...(occasion ? { occasion: { has: occasion } } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [products, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.product.count({ where }),
  ]);

  return {
    data: products.map(toCatalogProduct),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getCatalogProductBySlug(slug) {
  const product = await prisma.product.findFirst({
    where: { slug, active: true },
    include: productInclude,
  });

  if (!product) {
    throw new HttpError(404, 'Produto não encontrado');
  }

  return toCatalogProduct(product);
}
