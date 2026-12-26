import * as cartService from './cart.service.js';

export async function getCart(req, res) {
  const cart = await cartService.getCart(req.user.id);
  res.json({ cart });
}

export async function addItem(req, res) {
  const cart = await cartService.addCartItem(req.user.id, req.body);
  res.json({ cart });
}

export async function updateItem(req, res) {
  const cart = await cartService.updateCartItem(
    req.user.id,
    req.validatedParams.productId,
    req.body.quantity,
  );
  res.json({ cart });
}

export async function removeItem(req, res) {
  await cartService.removeCartItem(req.user.id, req.validatedParams.productId);
  res.status(204).end();
}

export async function clearCart(req, res) {
  await cartService.clearCart(req.user.id);
  res.status(204).end();
}
