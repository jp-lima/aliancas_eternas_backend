import * as catalogService from './catalog.service.js';

export async function list(req, res) {
  const result = await catalogService.listCatalogProducts(req.validatedQuery);
  res.json(result);
}

export async function getOne(req, res) {
  const product = await catalogService.getCatalogProductBySlug(req.validatedParams.slug);
  res.json({ product });
}
