import { getRedisClient } from "../lib/redis.js";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

// In-memory fallback counters when Redis is unavailable (single-node safety)
const localWindowCounts = new Map<string, { secondBucket: number; count: number }>();
const localCircuitBreakers = new Map<string, { failures: number; openUntil: number }>();

const REDIS_TPS_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
if current > tonumber(ARGV[1]) then
  return 0
end
return 1
`;

export interface TpsCheckResult {
  allowed: boolean;
  retryAfterMs: number;
  scope: string;
}

/**
 * Distributed 1-second fixed/sliding window TPS rate limiter backed by Redis,
 * with safe in-memory fallback when Redis is unreachable.
 */
export async function tryAcquireTpsSlot(
  scope: "global" | "customer" | "supplier" | "route" | "smpp_bind",
  entityId: string,
  limitPerSecond: number
): Promise<TpsCheckResult> {
  if (!limitPerSecond || limitPerSecond <= 0) {
    return { allowed: true, retryAfterMs: 0, scope };
  }

  const secondBucket = Math.floor(Date.now() / 1000);
  const redis = getRedisClient();

  if (redis && redis.status === "ready") {
    const key = `${env.REDIS_KEY_PREFIX}tps:${scope}:${entityId}:${secondBucket}`;
    try {
      const allowed = await redis.eval(REDIS_TPS_LUA, 1, key, String(limitPerSecond), "2000");
      if (Number(allowed) === 1) {
        return { allowed: true, retryAfterMs: 0, scope };
      }
      const msIntoSecond = Date.now() % 1000;
      return {
        allowed: false,
        retryAfterMs: Math.max(50, 1050 - msIntoSecond),
        scope,
      };
    } catch (err: any) {
      logger.warn("TpsLimiter", "Redis eval fallback to local memory", {
        scope,
        entityId,
        error: err?.message || String(err),
      });
    }
  }

  // Local fallback
  const localKey = `${scope}:${entityId}`;
  const entry = localWindowCounts.get(localKey);
  if (!entry || entry.secondBucket !== secondBucket) {
    localWindowCounts.set(localKey, { secondBucket, count: 1 });
    return { allowed: true, retryAfterMs: 0, scope };
  }

  if (entry.count >= limitPerSecond) {
    const msIntoSecond = Date.now() % 1000;
    return {
      allowed: false,
      retryAfterMs: Math.max(50, 1050 - msIntoSecond),
      scope,
    };
  }

  entry.count += 1;
  return { allowed: true, retryAfterMs: 0, scope };
}

export async function enforceMultiTierTps(params: {
  customerId: string;
  customerTps: number;
  supplierId: string;
  supplierTps: number;
}): Promise<TpsCheckResult> {
  const globalRes = await tryAcquireTpsSlot("global", "platform", env.GLOBAL_PLATFORM_TPS);
  if (!globalRes.allowed) return globalRes;

  const custRes = await tryAcquireTpsSlot("customer", params.customerId, params.customerTps);
  if (!custRes.allowed) return custRes;

  const supRes = await tryAcquireTpsSlot("supplier", params.supplierId, params.supplierTps);
  if (!supRes.allowed) return supRes;

  return { allowed: true, retryAfterMs: 0, scope: "ok" };
}

const CIRCUIT_FAILURE_THRESHOLD = 8;
const CIRCUIT_OPEN_DURATION_MS = 30_000;

export async function isSupplierCircuitOpen(supplierId: string): Promise<boolean> {
  const redis = getRedisClient();
  if (redis && redis.status === "ready") {
    try {
      const openFlag = await redis.get(`${env.REDIS_KEY_PREFIX}cb:open:${supplierId}`);
      if (openFlag === "1") return true;
    } catch {
      // fall through to local
    }
  }

  const local = localCircuitBreakers.get(supplierId);
  if (local && local.openUntil > Date.now()) {
    return true;
  }
  return false;
}

export async function recordSupplierDispatchOutcome(supplierId: string, success: boolean): Promise<void> {
  const redis = getRedisClient();

  if (success) {
    localCircuitBreakers.delete(supplierId);
    if (redis && redis.status === "ready") {
      try {
        await redis.del(
          `${env.REDIS_KEY_PREFIX}cb:fail:${supplierId}`,
          `${env.REDIS_KEY_PREFIX}cb:open:${supplierId}`
        );
      } catch {
        // ignore
      }
    }
    return;
  }

  const current = localCircuitBreakers.get(supplierId) || { failures: 0, openUntil: 0 };
  current.failures += 1;
  if (current.failures >= CIRCUIT_FAILURE_THRESHOLD) {
    current.openUntil = Date.now() + CIRCUIT_OPEN_DURATION_MS;
    logger.warn("CircuitBreaker", `Opened circuit for supplier ${supplierId} for ${CIRCUIT_OPEN_DURATION_MS}ms`);
  }
  localCircuitBreakers.set(supplierId, current);

  if (redis && redis.status === "ready") {
    try {
      const failKey = `${env.REDIS_KEY_PREFIX}cb:fail:${supplierId}`;
      const count = await redis.incr(failKey);
      if (count === 1) {
        await redis.pexpire(failKey, 60_000);
      }
      if (count >= CIRCUIT_FAILURE_THRESHOLD) {
        await redis.set(`${env.REDIS_KEY_PREFIX}cb:open:${supplierId}`, "1", "PX", CIRCUIT_OPEN_DURATION_MS);
      }
    } catch {
      // ignore
    }
  }
}
