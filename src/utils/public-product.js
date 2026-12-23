export const productInclude = {
  media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
};

function formatDecimal(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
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
    media: (product.media ?? []).map((media) => ({
      id: media.id,
      position: media.position,
      imageUrl: media.imageUrl,
      createdAt: media.createdAt,
    })),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
