import { app } from './app.js';
import { env } from './config/env.js';
import {
  startOrderTimeoutJob,
  stopOrderTimeoutJob,
} from './jobs/order-timeout.job.js';

const server = app.listen(env.PORT, () => {
  console.log(`API running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

startOrderTimeoutJob();

function shutdown(signal) {
  console.log(`${signal} received, shutting down...`);
  stopOrderTimeoutJob();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
