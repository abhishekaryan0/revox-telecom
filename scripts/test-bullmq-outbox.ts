import assert from "assert";
import { prisma } from "../src/lib/prisma.js";
import { getRedisHealth, closeRedisConnections } from "../src/lib/redis.js";
import { getAllQueueMetrics, closeAllQueues } from "../src/queues/queue.registry.js";
import { outboxPublisherService } from "../src/queues/outbox-publisher.service.js";
import {
  tryAcquireTpsSlot,
  isSupplierCircuitOpen,
  recordSupplierDispatchOutcome,
} from "../src/queues/tps-limiter.service.js";
import { billingAccountingService } from "../src/queues/billing-accounting.service.js";

async function main() {
  console.log("1. Testing Redis health & graceful offline handling...");
  const redisHealth = await getRedisHealth();
  assert(["up", "down", "disabled"].includes(redisHealth.status));
  console.log(`   Redis status: ${redisHealth.status}`);

  const metrics = await getAllQueueMetrics();
  assert.strictEqual(metrics.queues.length, 10);
  console.log(`   Queue registry initialized (${metrics.queues.length} queues).`);

  console.log("2. Testing TPS limiter & circuit breaker...");
  const testSupId = `test-sup-${Date.now()}`;
  const slot1 = await tryAcquireTpsSlot("supplier", testSupId, 2);
  const slot2 = await tryAcquireTpsSlot("supplier", testSupId, 2);
  const slot3 = await tryAcquireTpsSlot("supplier", testSupId, 2);
  assert.strictEqual(slot1.allowed, true);
  assert.strictEqual(slot2.allowed, true);
  assert.strictEqual(slot3.allowed, false);
  assert(slot3.retryAfterMs > 0);

  assert.strictEqual(await isSupplierCircuitOpen(testSupId), false);
  for (let i = 0; i < 8; i++) {
    await recordSupplierDispatchOutcome(testSupId, false);
  }
  assert.strictEqual(await isSupplierCircuitOpen(testSupId), true);
  await recordSupplierDispatchOutcome(testSupId, true);
  assert.strictEqual(await isSupplierCircuitOpen(testSupId), false);
  console.log("   TPS limiter & circuit breaker passed.");

  console.log("3. Testing Outbox stats & Billing idempotency...");
  const outboxStats = await outboxPublisherService.getOutboxStats();
  assert(typeof outboxStats.pending === "number");
  console.log(`   Outbox stats: pending=${outboxStats.pending}, published=${outboxStats.published}, failed=${outboxStats.failed}`);

  const sampleMsg = await prisma.customerMessage.findFirst({ select: { id: true, customerId: true } });
  if (sampleMsg) {
    const key = `test-idemp-${Date.now()}`;
    const first = await billingAccountingService.recordEvent({
      idempotencyKey: key,
      customerMessageId: sampleMsg.id,
      customerId: sampleMsg.customerId,
      eventType: "CHARGE_CUSTOMER",
      amount: 0.01,
      currency: "USD",
    });
    const second = await billingAccountingService.recordEvent({
      idempotencyKey: key,
      customerMessageId: sampleMsg.id,
      customerId: sampleMsg.customerId,
      eventType: "CHARGE_CUSTOMER",
      amount: 0.01,
      currency: "USD",
    });
    assert.strictEqual(first.recorded, true);
    assert.strictEqual(second.duplicate, true);
    await prisma.billingEvent.deleteMany({ where: { idempotencyKey: key } });
    console.log("   Billing idempotency passed.");
  }

  console.log("ALL BULLMQ, OUTBOX, TPS, AND BILLING CHECKS PASSED.");
}

main()
  .catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await closeAllQueues();
    await closeRedisConnections();
    await prisma.$disconnect();
  });
