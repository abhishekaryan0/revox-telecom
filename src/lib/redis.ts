import { Redis, type RedisOptions } from "ioredis";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

let sharedClient: Redis | null = null;
const managedConnections = new Set<Redis>();

function buildBaseRedisOptions(purpose: "api" | "bullmq"): RedisOptions {
  const options: RedisOptions = {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    db: env.REDIS_DB,
    connectTimeout: env.REDIS_CONNECTION_TIMEOUT,
    lazyConnect: true,
    enableOfflineQueue: purpose === "api" ? false : true,
    maxRetriesPerRequest: purpose === "bullmq" ? null : env.REDIS_MAX_RETRIES,
    enableReadyCheck: purpose === "bullmq" ? false : true,
    retryStrategy(times: number) {
      if (!env.REDIS_ENABLED) return null;
      if (times > env.REDIS_MAX_RETRIES && purpose === "api") {
        return Math.min(times * 500, 10000);
      }
      return Math.min(times * 250, 5000);
    },
  };

  if (env.REDIS_USERNAME) {
    options.username = env.REDIS_USERNAME;
  }
  if (env.REDIS_PASSWORD) {
    options.password = env.REDIS_PASSWORD;
  }
  if (env.REDIS_TLS) {
    options.tls = { rejectUnauthorized: true };
  }

  return options;
}

function attachLifecycleLogs(client: Redis, name: string) {
  let lastErrorLogAt = 0;

  client.on("ready", () => {
    logger.info("Redis", `${name} connection ready (${env.REDIS_HOST}:${env.REDIS_PORT}/db${env.REDIS_DB})`);
  });

  client.on("error", (err) => {
    const now = Date.now();
    if (now - lastErrorLogAt > 15000) {
      lastErrorLogAt = now;
      logger.warn("Redis", `${name} connection error`, { error: err?.message || String(err) });
    }
  });

  client.on("close", () => {
    logger.debug("Redis", `${name} connection closed`);
  });
}

export function getRedisClient(): Redis | null {
  if (!env.REDIS_ENABLED) return null;
  if (!sharedClient) {
    sharedClient = new Redis(buildBaseRedisOptions("api"));
    attachLifecycleLogs(sharedClient, "shared-api");
    managedConnections.add(sharedClient);
  }
  return sharedClient;
}

export function createBullMqConnection(name = "bullmq"): Redis {
  const client = new Redis(buildBaseRedisOptions("bullmq"));
  attachLifecycleLogs(client, name);
  managedConnections.add(client);
  return client;
}

export async function isRedisAvailable(): Promise<boolean> {
  if (!env.REDIS_ENABLED) return false;
  const client = getRedisClient();
  if (!client) return false;
  try {
    if (client.status === "wait") {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}

export interface RedisHealthReport {
  status: "up" | "down" | "disabled";
  latencyMs: number | null;
  usedMemoryHuman: string | null;
  usedMemoryBytes: number | null;
  connectedClients: number | null;
  error?: string;
}

export async function getRedisHealth(): Promise<RedisHealthReport> {
  if (!env.REDIS_ENABLED) {
    return {
      status: "disabled",
      latencyMs: null,
      usedMemoryHuman: null,
      usedMemoryBytes: null,
      connectedClients: null,
    };
  }

  const client = getRedisClient();
  if (!client) {
    return {
      status: "down",
      latencyMs: null,
      usedMemoryHuman: null,
      usedMemoryBytes: null,
      connectedClients: null,
      error: "Redis client unavailable",
    };
  }

  const start = Date.now();
  try {
    if (client.status === "wait") {
      await client.connect();
    }
    await client.ping();
    const latencyMs = Date.now() - start;

    let usedMemoryHuman: string | null = null;
    let usedMemoryBytes: number | null = null;
    let connectedClients: number | null = null;

    try {
      const info = await client.info("memory");
      const memHumanMatch = info.match(/used_memory_human:([^\r\n]+)/);
      const memBytesMatch = info.match(/used_memory:(\d+)/);
      if (memHumanMatch?.[1]) usedMemoryHuman = memHumanMatch[1].trim();
      if (memBytesMatch?.[1]) usedMemoryBytes = Number(memBytesMatch[1]);

      const clientsInfo = await client.info("clients");
      const clientsMatch = clientsInfo.match(/connected_clients:(\d+)/);
      if (clientsMatch?.[1]) connectedClients = Number(clientsMatch[1]);
    } catch {
      // INFO command may be restricted on managed Redis
    }

    return {
      status: "up",
      latencyMs,
      usedMemoryHuman,
      usedMemoryBytes,
      connectedClients,
    };
  } catch (err: any) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      usedMemoryHuman: null,
      usedMemoryBytes: null,
      connectedClients: null,
      error: err?.message || "Redis ping failed",
    };
  }
}

export async function closeRedisConnections(): Promise<void> {
  const closing: Promise<void>[] = [];
  for (const conn of managedConnections) {
    closing.push(
      conn
        .quit()
        .then(() => undefined)
        .catch(() => {
          conn.disconnect();
        })
    );
  }
  await Promise.allSettled(closing);
  managedConnections.clear();
  sharedClient = null;
  logger.info("Redis", "All Redis connections closed gracefully");
}
