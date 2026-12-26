export const productInclude = {
  media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
};

function formatDecimal(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
}

function serializeMedia(media = []) {
  return media.map((item) => ({
    id: item.id,
    position: item.position,
    imageUrl: item.imageUrl,
    createdAt: item.createdAt,
  }));
}

export function toPublicProduct(product) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    sku: product.sku ?? null,
    description: product.description,
    price: formatDecimal(product.price),
    material: product.material,
    occasion: product.occasion,
    size: formatDecimal(product.size),
    stock: product.stock,
    weight: formatDecimal(product.weight),
    engravingAvailable: product.engravingAvailable,
    active: product.active,
    media: serializeMedia(product.media),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

export function toCatalogProduct(product) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    price: formatDecimal(product.price),
    material: product.material,
    occasion: product.occasion,
    size: formatDecimal(product.size),
    stock: product.stock,
    weight: formatDecimal(product.weight),
    engravingAvailable: product.engravingAvailable,
    media: serializeMedia(product.media),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
