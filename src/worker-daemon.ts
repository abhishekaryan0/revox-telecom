import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { logger } from "./utils/logger.js";
import { startBullMqWorkers, stopBullMqWorkers } from "./queues/sms-workers.js";
import { startDlrRetryWorker, stopDlrRetryWorker } from "./modules/dlr-retry/dlr-retry.worker.js";
import { closeAllSmppSupplierSessions } from "./modules/supplier/adapters/smpp-supplier.adapter.js";

async function bootstrap() {
  logger.info("WorkerDaemon", `Starting RevoxTelecom BullMQ Worker Daemon [${env.NODE_ENV}]`);
  startDlrRetryWorker(5000);
  const res = await startBullMqWorkers();
  if (!res.started) {
    logger.warn("WorkerDaemon", `BullMQ workers did not start immediately (${res.reason}); retrying every 10s`);
    const retryTimer = setInterval(async () => {
      const attempt = await startBullMqWorkers();
      if (attempt.started) {
        clearInterval(retryTimer);
      }
    }, 10_000);
    retryTimer.unref();
  }
}

const shutdown = async (signal: string) => {
  logger.info("WorkerDaemon", `${signal} received, shutting down gracefully`);
  await stopDlrRetryWorker();
  await closeAllSmppSupplierSessions();
  await stopBullMqWorkers();
  await prisma.$disconnect();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  logger.error("WorkerDaemon", "Unhandled rejection", { reason: String(reason) });
});

void bootstrap();
