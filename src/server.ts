import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { logger } from "./utils/logger.js";
import { startDlrRetryWorker, stopDlrRetryWorker } from "./modules/dlr-retry/dlr-retry.worker.js";
import { closeAllQueues } from "./queues/queue.registry.js";
import { closeRedisConnections } from "./lib/redis.js";
import { closeAllSmppSupplierSessions } from "./modules/supplier/adapters/smpp-supplier.adapter.js";

const server = app.listen(env.PORT, () => {
  logger.info("Server", `Revox Telecom API running on port ${env.PORT} [${env.NODE_ENV}]`);
  startDlrRetryWorker();
});

const shutdown = async (signal: string) => {
  logger.info("Server", `${signal} received, shutting down`);
  await stopDlrRetryWorker();
  await closeAllSmppSupplierSessions();
  await closeAllQueues();
  await closeRedisConnections();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  logger.error("Server", "Unhandled rejection", { reason: String(reason) });
});
