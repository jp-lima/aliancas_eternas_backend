import { toAdminOrder } from '../../utils/public-order.js';
import * as orderService from './order.service.js';

export async function list(req, res) {
  const { data, meta } = await orderService.listAdminOrders(req.validatedQuery);
  res.json({ data: data.map(toAdminOrder), meta });
}

export async function getOne(req, res) {
  const order = await orderService.getAdminOrder(req.validatedParams.id);
  res.json({ order: toAdminOrder(order) });
}

export async function updateStatus(req, res) {
  const order = await orderService.changeOrderStatus(
    req.validatedParams.id,
    req.body.status,
  );

  res.json({ order: toAdminOrder(order) });
}
