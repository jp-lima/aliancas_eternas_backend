import cron from 'node-cron';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { changeOrderStatus } from '../modules/orders/order.service.js';

const ORDER_TIMEOUT_MS = 60 * 60 * 1000;

let task = null;
let running = false;

export async function runOrderTimeoutJob(now = new Date()) {
  if (running) {
    return { skipped: true, processed: 0, failed: 0 };
  }

  running = true;

  try {
    const reference = now instanceof Date ? now : new Date(now);
    const cutoff = new Date(reference.getTime() - ORDER_TIMEOUT_MS);

    const orders = await prisma.order.findMany({
      where: {
        status: 'PEDIDO',
        createdAt: { lt: cutoff },
      },
      select: { id: true },
    });

    let processed = 0;
    let failed = 0;

    for (const order of orders) {
      try {
        await changeOrderStatus(order.id, 'N_PAGO', {
          allowedFrom: ['PEDIDO'],
        });
        processed += 1;
      } catch (err) {
        failed += 1;
        console.error(`Erro ao expirar pedido ${order.id}:`, err);
      }
    }

    return { skipped: false, processed, failed };
  } finally {
    running = false;
  }
}

export function startOrderTimeoutJob() {
  if (task) return task;

  task = cron.schedule(env.ORDER_TIMEOUT_JOB_SCHEDULE, () => {
    runOrderTimeoutJob().catch((err) => {
      console.error('Erro no job de expiração de pedidos:', err);
    });
  });

  return task;
}

export function stopOrderTimeoutJob() {
  if (!task) return;

  task.stop();
  task = null;
}
