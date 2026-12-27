import { toPublicOrder } from '../../utils/public-order.js';
import * as orderService from './order.service.js';

export async function checkout(req, res) {
  const { order, initPoint } = await orderService.createCheckout(
    req.user.id,
    req.body,
  );

  res.status(201).json({ order: toPublicOrder(order), initPoint });
}

export async function list(req, res) {
  const { data, meta } = await orderService.listUserOrders(
    req.user.id,
    req.validatedQuery,
  );

  res.json({ data: data.map(toPublicOrder), meta });
}

export async function getOne(req, res) {
  const order = await orderService.getUserOrder(
    req.user.id,
    req.validatedParams.id,
  );

  res.json({ order: toPublicOrder(order) });
}
