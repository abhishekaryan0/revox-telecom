import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { isRedisAvailable } from "../lib/redis.js";
import { enqueueJob } from "./queue.registry.js";
import type { QueueName } from "./queue.constants.js";
import { logger } from "../utils/logger.js";

export interface OutboxPublishStats {
  pending: number;
  failed: number;
  published: number;
  oldestPendingAgeMs: number | null;
}

export const outboxPublisherService = {
  /**
   * Poll unpublished QueueOutboxEvent rows and push them to BullMQ idempotently.
   * Marks events PUBLISHED only after BullMQ confirms persistence.
   */
  async publishPendingEvents(batchSize = env.QUEUE_OUTBOX_BATCH_SIZE): Promise<{
    scanned: number;
    published: number;
    deferred: number;
  }> {
    const redisUp = await isRedisAvailable();
    if (!redisUp) {
      return { scanned: 0, published: 0, deferred: 0 };
    }

    const now = new Date();
    const pendingEvents = await prisma.queueOutboxEvent.findMany({
      where: {
        status: "PENDING",
        nextAttemptAt: { lte: now },
      },
      orderBy: { createdAt: "asc" },
      take: batchSize,
    });

    if (pendingEvents.length === 0) {
      return { scanned: 0, published: 0, deferred: 0 };
    }

    let published = 0;
    let deferred = 0;

    for (const evt of pendingEvents) {
      const result = await enqueueJob(
        evt.queueName as QueueName,
        evt.jobName,
        evt.payload as Record<string, any>,
        { jobId: evt.jobId }
      );

      if (result.queued) {
        await prisma.queueOutboxEvent.update({
          where: { id: evt.id },
          data: {
            status: "PUBLISHED",
            publishedAt: new Date(),
            lastError: null,
          },
        });
        published += 1;
      } else {
        const nextAttempts = evt.attempts + 1;
        const exhausted = nextAttempts >= evt.maxAttempts;
        const backoffMs = Math.min(60_000, Math.pow(2, nextAttempts) * 1000);

        await prisma.queueOutboxEvent.update({
          where: { id: evt.id },
          data: {
            attempts: nextAttempts,
            status: exhausted ? "FAILED" : "PENDING",
            nextAttemptAt: new Date(Date.now() + backoffMs),
            lastError: result.reason || "REDIS_PUBLISH_FAILED",
          },
        });
        deferred += 1;
      }
    }

    if (deferred > 0) {
      logger.warn("OutboxPublisher", "Some outbox events deferred", {
        scanned: pendingEvents.length,
        published,
        deferred,
      });
    }

    return { scanned: pendingEvents.length, published, deferred };
  },

  async getOutboxStats(): Promise<OutboxPublishStats> {
    const [groups, oldestPending] = await Promise.all([
      prisma.queueOutboxEvent.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      prisma.queueOutboxEvent.findFirst({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
    ]);

    let pending = 0;
    let failed = 0;
    let published = 0;
    for (const g of groups) {
      if (g.status === "PENDING") pending = g._count.id;
      else if (g.status === "FAILED") failed = g._count.id;
      else if (g.status === "PUBLISHED") published = g._count.id;
    }

    const oldestPendingAgeMs = oldestPending
      ? Math.max(0, Date.now() - oldestPending.createdAt.getTime())
      : null;

    return { pending, failed, published, oldestPendingAgeMs };
  },
};
