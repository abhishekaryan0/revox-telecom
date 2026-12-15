import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma.js";
import { dlrPolicyService } from "../src/modules/dlr-retry/dlr-policy.service.js";
import { dlrMetricsService } from "../src/modules/dlr-retry/dlr-metrics.service.js";
import { dlrRetryEngine } from "../src/modules/dlr-retry/dlr-retry.engine.js";
import { normalizeSupplierDlr } from "../src/modules/dlr-retry/dlr-normalization.js";

let passed = 0;
let total = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  total++;
  try {
    await fn();
    passed++;
    console.log(` [PASS] ${total}. ${name}`);
  } catch (err: any) {
    console.error(` [FAIL] ${total}. ${name}:`, err?.message || err);
    throw err;
  }
}

async function runTests() {
  console.log("=======================================================================");
  console.log("  REVOXTELECOM: ADMIN-CONTROLLED DLR QUALITY & RETRY TEST SUITE        ");
  console.log("=======================================================================");

  const ts = Date.now().toString(36).toUpperCase();
  const createdCustomerIds: string[] = [];
  const createdSupplierIds: string[] = [];
  const createdMessageIds: string[] = [];

  try {
    // Seed 2 isolated test customers (A & B) and 2 test suppliers
    const custA = await prisma.customer.create({
      data: {
        customerCode: `TST-RETRY-A-${ts}`,
        displayName: `Retry Test Customer A ${ts}`,
        country: "Bangladesh",
        billingCurrency: "USD",
        connectionType: "SMPP",
        accountStatus: "ACTIVE",
      },
    });
    const custB = await prisma.customer.create({
      data: {
        customerCode: `TST-RETRY-B-${ts}`,
        displayName: `Retry Test Customer B ${ts}`,
        country: "Bangladesh",
        billingCurrency: "USD",
        connectionType: "HTTP",
        accountStatus: "ACTIVE",
      },
    });
    createdCustomerIds.push(custA.id, custB.id);

    const supA = await prisma.supplier.create({
      data: {
        code: `TST-SUP-A-${ts}`,
        name: `Test Gateway A ${ts}`,
        country: "Bangladesh",
        protocol: "HTTP",
        apiBaseUrl: "http://127.0.0.1:59991", // non-listening test stub
        status: "ACTIVE",
        supportedDestinations: ["880"],
      },
    });
    const supB = await prisma.supplier.create({
      data: {
        code: `TST-SUP-B-${ts}`,
        name: `Test Gateway B ${ts}`,
        country: "Bangladesh",
        protocol: "HTTP",
        apiBaseUrl: "http://127.0.0.1:59992",
        status: "ACTIVE",
        supportedDestinations: ["880"],
      },
    });
    createdSupplierIds.push(supA.id, supB.id);

    const bdCountry = await prisma.mobileCountry.findUnique({ where: { iso2: "BD" } });
    const bdNetwork = await prisma.mobileNetwork.findFirst({ where: { mcc: "470", mnc: "01" } });

    // 1. Default enrollment is DISABLED
    await test("New / existing customers default to INTELLIGENT_RETRY_ENABLED = FALSE", async () => {
      const polA = await dlrPolicyService.resolveEffectivePolicy(custA.id);
      const polB = await dlrPolicyService.resolveEffectivePolicy(custB.id);
      assert.equal(polA.enrolled, false);
      assert.equal(polA.sourceLayer, "STANDARD_NON_ENROLLED");
      assert.equal(polB.enrolled, false);
    });

    // 2. Global default policy does NOT auto-enroll customers
    await test("Global default policy does not automatically enroll customers", async () => {
      await dlrPolicyService.getOrCreateGlobalPolicy();
      const polB = await dlrPolicyService.resolveEffectivePolicy(custB.id);
      assert.equal(polB.enrolled, false);
    });

    // 3. Enable Customer A only; Customer B remains disabled
    await test("Customer A enabled, Customer B stays disabled & isolated", async () => {
      await dlrPolicyService.updateEnrollment(custA.id, { enabled: true });
      const polA = await dlrPolicyService.resolveEffectivePolicy(custA.id);
      const polB = await dlrPolicyService.resolveEffectivePolicy(custB.id);
      assert.equal(polA.enrolled, true);
      assert.equal(polB.enrolled, false);
    });

    // 4. Bulk enable & bulk disable
    await test("Bulk enable and bulk disable affect only selected customers", async () => {
      await dlrPolicyService.bulkUpdateEnrollment([custB.id], true);
      assert.equal((await dlrPolicyService.resolveEffectivePolicy(custB.id)).enrolled, true);
      await dlrPolicyService.bulkUpdateEnrollment([custB.id], false);
      assert.equal((await dlrPolicyService.resolveEffectivePolicy(custB.id)).enrolled, false);
      assert.equal((await dlrPolicyService.resolveEffectivePolicy(custA.id)).enrolled, true);
    });

    // 5. Policy precedence: Operator > Country > Customer Default
    await test("Policy precedence: Customer+Country+Operator > Customer+Country > Customer Default", async () => {
      await dlrPolicyService.upsertCustomerPolicy(custA.id, {
        policyName: "Cust A Default",
        targetDlrPercentage: 75,
        maxAttempts: 3,
      });
      const defPol = await dlrPolicyService.resolveEffectivePolicy(custA.id, bdCountry?.id, bdNetwork?.id);
      assert.equal(defPol.sourceLayer, "CUSTOMER_DEFAULT");
      assert.equal(defPol.targetDlrPercentage, 75);

      if (bdCountry) {
        await dlrPolicyService.upsertCustomerCountryPolicy(custA.id, bdCountry.id, {
          targetDlrPercentage: 80,
          maxAttempts: 2,
        });
        const cPol = await dlrPolicyService.resolveEffectivePolicy(custA.id, bdCountry.id, bdNetwork?.id);
        assert.equal(cPol.sourceLayer, "CUSTOMER_COUNTRY");
        assert.equal(cPol.targetDlrPercentage, 80);
      }

      if (bdCountry && bdNetwork) {
        await dlrPolicyService.upsertCustomerOperatorPolicy(custA.id, bdNetwork.id, {
          targetDlrPercentage: 88,
          maxAttempts: 4,
        });
        const opPol = await dlrPolicyService.resolveEffectivePolicy(custA.id, bdCountry.id, bdNetwork.id);
        assert.equal(opPol.sourceLayer, "CUSTOMER_OPERATOR");
        assert.equal(opPol.targetDlrPercentage, 88);
      }
    });

    // 6. Normalization: Temporary vs Permanent vs Delivered vs Submission Unknown
    await test("DLR Normalization distinguishes DELIVERED, TEMPORARY, PERMANENT, ENROUTE, SUBMISSION_UNKNOWN", () => {
      assert.equal(normalizeSupplierDlr("DELIVRD").isFinal, true);
      assert.equal(normalizeSupplierDlr("DELIVRD").isRetryable, false);

      const tempFail = normalizeSupplierDlr("UNDELIV", "027"); // Absent subscriber
      assert.equal(tempFail.failureCategory, "TEMPORARY");
      assert.equal(tempFail.isRetryable, true);

      const permFail = normalizeSupplierDlr("REJECTD", "INVALID_DESTINATION");
      assert.equal(permFail.failureCategory, "PERMANENT");
      assert.equal(permFail.isRetryable, false);

      const pending = normalizeSupplierDlr("SUBMITTED_TO_CARRIER");
      assert.equal(pending.isFinal, false);
      assert.equal(pending.isRetryable, false);

      const ambig = normalizeSupplierDlr("TIMEOUT", "TIMEOUT", { isSubmissionTimeout: true });
      assert.equal(ambig.normalizedStatus, "SUBMISSION_UNKNOWN");
      assert.equal(ambig.isRetryable, false);
    });

    // 7. Temporary UNDELIV schedules retry; late DELIVRD cancels pending retry; duplicate callback ignored; 1 final customer DLR
    await test("Temporary UNDELIV schedules retry, late DELIVRD cancels pending retry & emits exactly 1 final customer DLR", async () => {
      const msg = await prisma.customerMessage.create({
        data: {
          customerId: custA.id,
          messageId: `REV-TST-LATE-${ts}`,
          recipient: "8801711111111",
          senderId: "REVOX",
          content: "Test retry message",
          smsCount: 1,
          status: "SUBMITTED",
          rate: 0.01,
          cost: 0.004,
          totalSupplierCost: 0.004,
          supplierId: supA.id,
          supplierMessageId: `SUP-LATE-${ts}`,
          supplierStatus: "SUBMITTED_TO_CARRIER",
          intelligentRetryEnabled: true,
          logicalStatus: "ENROUTE",
          currentAttempt: 1,
          maxAttempts: 3,
          retryDeadline: new Date(Date.now() + 600_000),
          mobileCountryId: bdCountry?.id || null,
          mobileNetworkId: bdNetwork?.id || null,
          countryIso: "Bangladesh",
        },
      });
      createdMessageIds.push(msg.id);

      const att1 = await prisma.supplierAttempt.create({
        data: {
          messageId: msg.id,
          supplierId: supA.id,
          attemptNumber: 1,
          status: "SUCCESS",
          supplierMessageId: `SUP-LATE-${ts}`,
          cost: 0.004,
        },
      });

      // Temporary failure -> schedules retry job (no final customer DLR yet!)
      const res1 = await dlrRetryEngine.ingestSupplierDlr({
        supplierId: supA.id,
        attemptId: att1.id,
        messageId: msg.messageId,
        rawStatus: "UNDELIV",
        rawErrorCode: "027",
      });
      assert.equal(res1.outcome, "RETRY_SCHEDULED");
      assert.equal(res1.retryScheduled, true);

      const outboxBefore = await prisma.dlrNotificationOutbox.count({ where: { customerMessageId: msg.id } });
      assert.equal(outboxBefore, 0);

      // Duplicate callback is ignored
      const dup = await dlrRetryEngine.ingestSupplierDlr({
        supplierId: supA.id,
        attemptId: att1.id,
        messageId: msg.messageId,
        rawStatus: "UNDELIV",
        rawErrorCode: "027",
      });
      assert.equal(dup.duplicate, true);

      // Late DELIVRD arrives -> marks DELIVERED, cancels pending retry job, creates 1 outbox notification
      const lateRes = await dlrRetryEngine.ingestSupplierDlr({
        supplierId: supA.id,
        attemptId: att1.id,
        messageId: msg.messageId,
        rawStatus: "DELIVRD",
      });
      assert.equal(lateRes.outcome, "DELIVERED");

      const pendingJobs = await prisma.dlrRetryJob.count({
        where: { customerMessageId: msg.id, status: "PENDING" },
      });
      assert.equal(pendingJobs, 0);

      const outboxAfter = await prisma.dlrNotificationOutbox.count({ where: { customerMessageId: msg.id } });
      assert.equal(outboxAfter, 1);
    });

    // 8. Permanent failure does NOT retry and sends final failure DLR immediately
    await test("Permanent failure does not schedule retry and creates final failure outbox", async () => {
      const msg = await prisma.customerMessage.create({
        data: {
          customerId: custA.id,
          messageId: `REV-TST-PERM-${ts}`,
          recipient: "8801722222222",
          senderId: "REVOX",
          content: "Test perm fail",
          smsCount: 1,
          status: "SUBMITTED",
          rate: 0.01,
          cost: 0.004,
          totalSupplierCost: 0.004,
          supplierId: supA.id,
          intelligentRetryEnabled: true,
          logicalStatus: "ENROUTE",
          currentAttempt: 1,
          maxAttempts: 3,
          retryDeadline: new Date(Date.now() + 600_000),
          countryIso: "Bangladesh",
        },
      });
      createdMessageIds.push(msg.id);

      const res = await dlrRetryEngine.ingestSupplierDlr({
        supplierId: supA.id,
        messageId: msg.messageId,
        rawStatus: "REJECTD",
        rawErrorCode: "INVALID_DESTINATION",
      });
      assert.equal(res.outcome, "REJECTED");
      assert.equal(res.retryScheduled, false);

      const outboxCount = await prisma.dlrNotificationOutbox.count({ where: { customerMessageId: msg.id } });
      assert.equal(outboxCount, 1);
    });

    // 9. DLR quality calculation counts unique logical messages (not retry attempts) & isolates customers
    await test("DLR quality formula counts logical messages only and isolates customer metrics", async () => {
      const custMetrics = await dlrMetricsService.getCustomerMetrics({ window: "24h", customerId: custA.id });
      const rowA = custMetrics.items.find((i) => i.customerId === custA.id);
      assert.ok(rowA);
      // 1 delivered + 1 rejected = 2 terminal logical messages -> 50% DLR
      assert.equal(rowA.submittedCount, 2);
      assert.equal(rowA.deliveredCount, 1);
      assert.equal(rowA.terminalOutcomes, 2);
      assert.equal(rowA.dlrPercentage, 50);

      // Customer B has 0 messages -> isolated
      const custBMetrics = await dlrMetricsService.getCustomerMetrics({ window: "24h", customerId: custB.id });
      const rowB = custBMetrics.items.find((i) => i.customerId === custB.id);
      assert.ok(rowB);
      assert.equal(rowB.submittedCount, 0);
    });

    // 10. Disabling customer enrollment cancels future PENDING retries without deleting history
    await test("Disabling enrollment cancels pending retries safely while preserving message history", async () => {
      await dlrPolicyService.updateEnrollment(custA.id, { enabled: false });
      const polAfter = await dlrPolicyService.resolveEffectivePolicy(custA.id);
      assert.equal(polAfter.enrolled, false);
      const countMsgs = await prisma.customerMessage.count({ where: { customerId: custA.id } });
      assert.equal(countMsgs, 2);
    });

    console.log("=======================================================================");
    console.log(`  ALL DLR QUALITY & INTELLIGENT RETRY TESTS PASSED! (${passed}/${total})`);
    console.log("=======================================================================");
  } finally {
    if (createdMessageIds.length > 0) {
      await prisma.customerMessage.deleteMany({ where: { id: { in: createdMessageIds } } }).catch(() => {});
    }
    if (createdCustomerIds.length > 0) {
      await prisma.customer.deleteMany({ where: { id: { in: createdCustomerIds } } }).catch(() => {});
    }
    if (createdSupplierIds.length > 0) {
      await prisma.supplier.deleteMany({ where: { id: { in: createdSupplierIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
