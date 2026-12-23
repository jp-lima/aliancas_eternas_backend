import * as productService from "./product.service.js";
import { parseMediaRequest } from "./product.schemas.js";

export async function list(req, res) {
  const result = await productService.listProducts(req.validatedQuery);
  res.json(result);
}

export async function getOne(req, res) {
  const product = await productService.getProductById(req.validatedParams.id);
  res.json({ product });
}

export async function create(req, res) {
  const media = parseMediaRequest(req);
  const product = await productService.createProduct(req.body, media);
  res.status(201).json({ product });
}

export async function update(req, res) {
  const media = parseMediaRequest(req);
  const product = await productService.updateProduct(
    req.validatedParams.id,
    req.body,
    media,
  );
  res.json({ product });
}

export async function remove(req, res) {
  await productService.deleteProduct(req.validatedParams.id);
  res.status(204).end();
}
