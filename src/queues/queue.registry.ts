import { Queue, type JobsOptions } from "bullmq";
import { env } from "../config/env.js";
import { createBullMqConnection, isRedisAvailable } from "../lib/redis.js";
import { logger } from "../utils/logger.js";
import {
  ALL_QUEUE_NAMES,
  DEFAULT_JOB_OPTIONS,
  QUEUE_NAMES,
  type QueueName,
} from "./queue.constants.js";

const queues = new Map<QueueName, Queue>();
let sharedQueueConnection: ReturnType<typeof createBullMqConnection> | null = null;

function getSharedQueueConnection() {
  if (!sharedQueueConnection) {
    sharedQueueConnection = createBullMqConnection("bullmq-producer");
  }
  return sharedQueueConnection;
}

export function getQueue(name: QueueName): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, {
      connection: getSharedQueueConnection(),
      prefix: env.REDIS_KEY_PREFIX,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    queues.set(name, queue);
  }
  return queue;
}

export async function enqueueJob<T extends Record<string, any>>(
  queueName: QueueName,
  jobName: string,
  payload: T,
  options: JobsOptions = {}
): Promise<{ queued: boolean; jobId?: string; reason?: string }> {
  if (!env.REDIS_ENABLED) {
    return { queued: false, reason: "REDIS_DISABLED" };
  }

  const healthy = await isRedisAvailable();
  if (!healthy) {
    return { queued: false, reason: "REDIS_UNAVAILABLE" };
  }

  try {
    const queue = getQueue(queueName);
    const job = await queue.add(jobName, payload, {
      ...DEFAULT_JOB_OPTIONS,
      ...options,
    });
    return { queued: true, jobId: job.id };
  } catch (err: any) {
    logger.warn("QueueRegistry", `Failed to enqueue job on ${queueName}`, {
      jobName,
      error: err?.message || String(err),
    });
    return { queued: false, reason: err?.message || "ENQUEUE_FAILED" };
  }
}

export interface QueueMetricsSnapshot {
  name: QueueName;
  waiting: number;
  active: number;
  delayed: number;
  completed: number;
  failed: number;
  paused: boolean;
  oldestWaitingAgeMs: number | null;
}

export async function getAllQueueMetrics(): Promise<{
  redisAvailable: boolean;
  queues: QueueMetricsSnapshot[];
}> {
  const redisAvailable = await isRedisAvailable();
  if (!redisAvailable) {
    return {
      redisAvailable: false,
      queues: ALL_QUEUE_NAMES.map((name) => ({
        name,
        waiting: 0,
        active: 0,
        delayed: 0,
        completed: 0,
        failed: 0,
        paused: false,
        oldestWaitingAgeMs: null,
      })),
    };
  }

  const snapshots = await Promise.all(
    ALL_QUEUE_NAMES.map(async (name) => {
      const q = getQueue(name);
      const [counts, paused, waitingJobs] = await Promise.all([
        q.getJobCounts("waiting", "active", "delayed", "completed", "failed"),
        q.isPaused(),
        q.getWaiting(0, 0),
      ]);
      const oldest = waitingJobs[0];
      const oldestWaitingAgeMs = oldest?.timestamp ? Math.max(0, Date.now() - oldest.timestamp) : null;

      return {
        name,
        waiting: counts.waiting || 0,
        active: counts.active || 0,
        delayed: counts.delayed || 0,
        completed: counts.completed || 0,
        failed: counts.failed || 0,
        paused,
        oldestWaitingAgeMs,
      };
    })
  );

  return {
    redisAvailable: true,
    queues: snapshots,
  };
}

export async function moveToDeadLetter(
  sourceQueue: QueueName,
  jobName: string,
  payload: Record<string, any>,
  errorMessage: string
) {
  return enqueueJob(
    QUEUE_NAMES.DEAD_LETTER,
    `dlq:${sourceQueue}:${jobName}`,
    {
      sourceQueue,
      jobName,
      payload,
      errorMessage,
      failedAt: new Date().toISOString(),
    },
    {
      jobId: `dlq:${sourceQueue}:${jobName}:${Date.now()}`,
      attempts: 1,
    }
  );
}

export async function closeAllQueues(): Promise<void> {
  const closers: Promise<void>[] = [];
  for (const queue of queues.values()) {
    closers.push(queue.close());
  }
  await Promise.allSettled(closers);
  queues.clear();
  sharedQueueConnection = null;
}
