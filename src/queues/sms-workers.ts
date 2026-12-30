import os from "os";
import { Worker, DelayedError, type Job } from "bullmq";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { createBullMqConnection, isRedisAvailable, closeRedisConnections } from "../lib/redis.js";
import { decryptCredential } from "../utils/crypto.js";
import { logger } from "../utils/logger.js";
import {
  QUEUE_NAMES,
  type QueueName,
  type SmsIngressJobPayload,
  type SmsRoutingJobPayload,
  type SupplierSubmissionJobPayload,
  type DlrIngestionJobPayload,
  type CustomerDlrNotificationJobPayload,
  type SmsRetryJobPayload,
  type BillingJobPayload,
  type ReconciliationJobPayload,
  type ReportingAnalyticsJobPayload,
} from "./queue.constants.js";
import { enqueueJob, moveToDeadLetter, closeAllQueues } from "./queue.registry.js";
import { outboxPublisherService } from "./outbox-publisher.service.js";
import {
  enforceMultiTierTps,
  isSupplierCircuitOpen,
  recordSupplierDispatchOutcome,
} from "./tps-limiter.service.js";
import { billingAccountingService } from "./billing-accounting.service.js";
import { destinationResolverService } from "../modules/switching/destination-resolver.service.js";
import { routingEngineService } from "../modules/switching/routing-engine.service.js";
import { getSupplierAdapter, isBulkSmsBdSupplier } from "../modules/supplier/adapters/adapter.factory.js";
import {
  getTodaySupplierAttemptCounts,
  resolveDailySupplierCap,
} from "../modules/supplier/supplier.service.js";
import { dlrPolicyService } from "../modules/dlr-retry/dlr-policy.service.js";
import { dlrRetryEngine } from "../modules/dlr-retry/dlr-retry.engine.js";
import { normalizeSupplierDlr } from "../modules/dlr-retry/dlr-normalization.js";

const activeWorkers: Worker[] = [];
let outboxTimer: NodeJS.Timeout | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;
let isOutboxTickRunning = false;

interface WorkerStat {
  queueName: QueueName;
  concurrency: number;
  processed: number;
  failed: number;
  totalLatencyMs: number;
}

const workerStats = new Map<string, WorkerStat>();

function registerWorker(
  workerName: string,
  queueName: QueueName,
  concurrency: number,
  processor: (job: Job<any>) => Promise<any>
) {
  const stat: WorkerStat = { queueName, concurrency, processed: 0, failed: 0, totalLatencyMs: 0 };
  workerStats.set(workerName, stat);

  const worker = new Worker(
    queueName,
    async (job) => {
      const start = Date.now();
      try {
        const res = await processor(job);
        stat.processed += 1;
        stat.totalLatencyMs += Date.now() - start;
        return res;
      } catch (err: any) {
        if (err instanceof DelayedError) {
          throw err;
        }
        stat.failed += 1;
        throw err;
      }
    },
    {
      connection: createBullMqConnection(`worker:${workerName}`),
      prefix: env.REDIS_KEY_PREFIX,
      concurrency,
    }
  );

  worker.on("failed", (job, err) => {
    logger.warn("BullMQWorker", `Job failed on ${queueName}`, {
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      error: err?.message || String(err),
    });
    if (job && job.attemptsMade >= (job.opts.attempts || 3)) {
      void moveToDeadLetter(queueName, job.name, job.data || {}, err?.message || "Max attempts reached");
    }
  });

  worker.on("error", (err) => {
    logger.error("BullMQWorker", `Worker error on ${queueName}`, {
      error: err?.message || String(err),
    });
  });

  activeWorkers.push(worker);
  return worker;
}

async function handleSmsIngress(job: Job<SmsIngressJobPayload>) {
  const { customerMessageId, messageId, customerId, campaignId, attemptNumber = 1 } = job.data;

  const msg = await prisma.customerMessage.findUnique({
    where: { id: customerMessageId },
    select: { id: true, status: true, campaignId: true },
  });
  if (!msg) return { skipped: "MESSAGE_NOT_FOUND" };

  if (["DELIVERED", "SUBMITTED", "FAILED", "REJECTED", "EXPIRED"].includes(msg.status)) {
    return { skipped: "ALREADY_PROCESSED", status: msg.status };
  }

  if (campaignId) {
    const campaign = await prisma.bulkCampaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    if (campaign?.status === "PAUSED") {
      await job.moveToDelayed(Date.now() + 10_000, job.token);
      throw new DelayedError();
    }
    if (campaign?.status === "CANCELLED") {
      await prisma.customerMessage.update({
        where: { id: customerMessageId },
        data: { status: "REJECTED", supplierStatus: "CAMPAIGN_CANCELLED" },
      });
      return { skipped: "CAMPAIGN_CANCELLED" };
    }
    await prisma.bulkCampaign.updateMany({
      where: { id: campaignId, status: "QUEUED" },
      data: { status: "PROCESSING" },
    });
  }

  await prisma.customerMessage.update({
    where: { id: customerMessageId },
    data: { status: "PROCESSING" },
  });

  await enqueueJob(
    QUEUE_NAMES.SMS_ROUTING,
    "route-sms",
    {
      customerMessageId,
      messageId,
      customerId,
      campaignId: campaignId || null,
      attemptNumber,
      excludeSupplierIds: [],
    } satisfies SmsRoutingJobPayload,
    { jobId: `route:${customerMessageId}:${attemptNumber}` }
  );

  return { routedQueued: true };
}

async function handleSmsRouting(job: Job<SmsRoutingJobPayload>) {
  const { customerMessageId, messageId, customerId, campaignId, attemptNumber, excludeSupplierIds = [] } = job.data;

  const msg = await prisma.customerMessage.findUnique({
    where: { id: customerMessageId },
  });
  if (!msg) return { skipped: "MESSAGE_NOT_FOUND" };
  if (["DELIVERED", "SUBMITTED", "EXPIRED"].includes(msg.status)) {
    return { skipped: "ALREADY_TERMINAL_OR_SUBMITTED", status: msg.status };
  }

  const destResolution = await destinationResolverService.resolve(msg.recipient);
  const routeSim = await routingEngineService.simulate({
    destinationNumber: msg.recipient,
    customerId,
    senderId: msg.selectedSenderId || msg.senderId,
    mcc: destResolution.mcc,
    mnc: destResolution.mnc,
    operatorName: destResolution.operatorName,
    metadataSource: (destResolution as any).metadataSource || (destResolution.mcc ? "INTERNAL_SERVICE" : "NONE"),
    metadataStatus: (destResolution as any).metadataStatus || (destResolution.mcc ? "UNVERIFIED" : "NONE"),
  });

  const allActiveSuppliers = await prisma.supplier.findMany({
    where: { status: "ACTIVE", id: { notIn: excludeSupplierIds } },
    orderBy: { createdAt: "asc" },
  });

  const limitedIds = allActiveSuppliers
    .filter((s) => s.dailyMessageLimit && s.dailyMessageLimit > 0)
    .map((s) => s.id);
  const todayCounts = await getTodaySupplierAttemptCounts(limitedIds);

  const eligibleSuppliers: typeof allActiveSuppliers = [];
  for (const s of allActiveSuppliers) {
    const cap = resolveDailySupplierCap(s.id, s.dailyMessageLimitMin, s.dailyMessageLimit);
    if (cap !== null && (todayCounts.get(s.id) || 0) >= cap) continue;
    if (await isSupplierCircuitOpen(s.id)) continue;
    eligibleSuppliers.push(s);
  }

  let selectedSupplier = eligibleSuppliers.find((s) => s.id === routeSim.selectedSupplier?.supplierId);
  if (!selectedSupplier) {
    selectedSupplier = eligibleSuppliers.find((s) =>
      s.supportedDestinations.some((d) => msg.recipient.startsWith(d.replace("*", "")))
    );
  }
  if (!selectedSupplier && eligibleSuppliers.length > 0) {
    selectedSupplier = eligibleSuppliers[0];
  }

  if (!selectedSupplier) {
    await prisma.customerMessage.update({
      where: { id: customerMessageId },
      data: {
        status: "FAILED",
        supplierStatus: "NO_ELIGIBLE_SUPPLIER",
      },
    });
    return { failed: "NO_ELIGIBLE_SUPPLIER" };
  }

  await prisma.customerMessage.update({
    where: { id: customerMessageId },
    data: {
      status: "ROUTED",
      supplierId: selectedSupplier.id,
      routeId: routeSim.selectedRule?.id || null,
      mcc: destResolution.mcc,
      mnc: destResolution.mnc,
      operatorName: destResolution.operatorName,
      countryIso: destResolution.countryName || null,
      mobileCountryId: (destResolution as any).mobileCountryId || null,
      mobileNetworkId: (destResolution as any).mobileNetworkId || null,
    },
  });

  await enqueueJob(
    QUEUE_NAMES.SUPPLIER_SUBMISSION,
    "submit-to-supplier",
    {
      customerMessageId,
      messageId,
      customerId,
      campaignId: campaignId || null,
      supplierId: selectedSupplier.id,
      routeId: routeSim.selectedRule?.id || null,
      attemptNumber,
      recipient: msg.recipient,
      senderId: selectedSupplier.defaultSenderId || msg.selectedSenderId || msg.senderId,
      content: msg.content,
      smsCount: msg.smsCount,
      costPerSms: Number((selectedSupplier.metadata as any)?.costPerSms || 0.005),
    } satisfies SupplierSubmissionJobPayload,
    { jobId: `submit:${customerMessageId}:${attemptNumber}:${selectedSupplier.id}` }
  );

  return { selectedSupplierId: selectedSupplier.id };
}

async function handleSupplierSubmission(job: Job<SupplierSubmissionJobPayload>) {
  const data = job.data;

  const [customer, supplier, msg] = await Promise.all([
    prisma.customer.findUnique({ where: { id: data.customerId }, select: { id: true, maximumTPS: true, billingCurrency: true } }),
    prisma.supplier.findUnique({
      where: { id: data.supplierId },
      include: { credentials: { where: { isActive: true }, take: 1 } },
    }),
    prisma.customerMessage.findUnique({ where: { id: data.customerMessageId }, select: { id: true, status: true, rate: true } }),
  ]);

  if (!customer || !supplier || !msg) return { skipped: "MISSING_ENTITY" };
  if (["DELIVERED", "SUBMITTED", "EXPIRED"].includes(msg.status)) {
    return { skipped: "ALREADY_SUBMITTED" };
  }

  // Enforce multi-tier TPS (global + customer + supplier)
  const tps = await enforceMultiTierTps({
    customerId: customer.id,
    customerTps: customer.maximumTPS || 50,
    supplierId: supplier.id,
    supplierTps: supplier.tpsLimit || 100,
  });

  if (!tps.allowed) {
    await job.moveToDelayed(Date.now() + tps.retryAfterMs, job.token);
    throw new DelayedError();
  }

  await prisma.customerMessage.update({
    where: { id: data.customerMessageId },
    data: { status: "SUBMITTING" },
  });

  const cred = supplier.credentials[0];
  let apiKey: string | undefined;
  let password: string | undefined;
  if (cred?.encryptedApiKey && cred.iv && cred.authTag) {
    try { apiKey = decryptCredential(cred.encryptedApiKey, cred.iv, cred.authTag); } catch { apiKey = cred.encryptedApiKey; }
  }
  if (cred?.encryptedPassword && cred.iv && cred.authTag) {
    try { password = decryptCredential(cred.encryptedPassword, cred.iv, cred.authTag); } catch { password = cred.encryptedPassword; }
  }

  const dispatchStart = Date.now();
  let success = false;
  let supplierMessageId: string | null = null;
  let supplierStatus = "SUBMITTED_TO_CARRIER";
  let messageStatus: "SUBMITTED" | "DELIVERED" | "FAILED" | "SUBMISSION_UNKNOWN" = "SUBMITTED";
  let errorMessage: string | null = null;
  let statusCode = 200;

  if (supplier.apiBaseUrl) {
    const adapter = getSupplierAdapter(supplier.code, supplier.metadata, supplier.protocol);
    try {
      const dispatchRes = await adapter.sendSms(
        supplier.apiBaseUrl,
        { username: cred?.username || undefined, apiKey, password, metadata: supplier.metadata },
        { to: data.recipient, content: data.content, senderId: data.senderId }
      );
      success = dispatchRes.success;
      if (dispatchRes.success) {
        const isBulkSmsBd = isBulkSmsBdSupplier(supplier.code, supplier.metadata, supplier.name);
        messageStatus = isBulkSmsBd ? "DELIVERED" : "SUBMITTED";
        supplierStatus = isBulkSmsBd ? "DELIVRD" : "SUBMITTED_TO_CARRIER";
        supplierMessageId = dispatchRes.supplierMessageId || `SUP-${Date.now()}`;
      } else {
        messageStatus = "FAILED";
        supplierStatus = "REJECTED_BY_CARRIER";
        errorMessage = dispatchRes.errorMessage || "Carrier rejected submission";
        statusCode = 502;
      }
    } catch (err: any) {
      const msgText = err?.message || String(err);
      const isTimeout = msgText.toLowerCase().includes("timeout") || msgText.toLowerCase().includes("abort");
      messageStatus = isTimeout ? "SUBMISSION_UNKNOWN" : "FAILED";
      supplierStatus = isTimeout ? "TIMEOUT_UNKNOWN" : "ADAPTER_ERROR";
      errorMessage = msgText;
      statusCode = isTimeout ? 504 : 500;
    }
  } else {
    messageStatus = "FAILED";
    supplierStatus = "NO_SUPPLIER_ENDPOINT";
    errorMessage = "Supplier apiBaseUrl not configured";
    statusCode = 422;
  }

  const latencyMs = Date.now() - dispatchStart;
  await recordSupplierDispatchOutcome(supplier.id, success);

  const attemptCost = data.costPerSms * data.smsCount;

  await prisma.$transaction([
    prisma.supplierAttempt.create({
      data: {
        messageId: data.customerMessageId,
        supplierId: supplier.id,
        routeId: data.routeId || null,
        attemptNumber: data.attemptNumber,
        statusCode,
        status: success ? "SUCCESS" : messageStatus === "SUBMISSION_UNKNOWN" ? "TIMEOUT" : "FAILED",
        submissionStatus: success ? "ACCEPTED" : messageStatus === "SUBMISSION_UNKNOWN" ? "SUBMISSION_UNKNOWN" : "REJECTED",
        deliveryStatus: messageStatus === "DELIVERED" ? "DELIVERED" : messageStatus === "SUBMISSION_UNKNOWN" ? "SUBMISSION_UNKNOWN" : messageStatus === "FAILED" ? "REJECTED" : "ENROUTE",
        rawProviderStatus: supplierStatus,
        supplierMessageId,
        errorMessage,
        latencyMs,
        cost: success ? attemptCost : 0,
      },
    }),
    prisma.customerMessage.update({
      where: { id: data.customerMessageId },
      data: {
        status: messageStatus,
        supplierId: supplier.id,
        supplierMessageId,
        supplierStatus,
        dlrStatus: messageStatus === "DELIVERED" ? "DELIVRD" : undefined,
        dlrTimestamp: messageStatus === "DELIVERED" ? new Date() : undefined,
        cost: success ? attemptCost : 0,
        totalSupplierCost: { increment: success ? attemptCost : 0 },
        currentAttempt: data.attemptNumber,
      },
    }),
  ]);

  if (success) {
    await enqueueJob(
      QUEUE_NAMES.BILLING,
      "charge-customer",
      {
        customerMessageId: data.customerMessageId,
        customerId: data.customerId,
        supplierId: supplier.id,
        eventType: "CHARGE_CUSTOMER",
        amount: Number(msg.rate),
        currency: customer.billingCurrency || "USD",
        idempotencyKey: `charge:${data.customerMessageId}`,
        description: `Bulk/Async SMS ${data.customerMessageId}`,
      } satisfies BillingJobPayload,
      { jobId: `billing:charge:${data.customerMessageId}` }
    );
  } else if (messageStatus === "SUBMISSION_UNKNOWN") {
    await enqueueJob(
      QUEUE_NAMES.RECONCILIATION,
      "reconcile-unknown",
      {
        customerMessageId: data.customerMessageId,
        supplierId: supplier.id,
        mode: "UNKNOWN_SUBMISSION",
      } satisfies ReconciliationJobPayload,
      { delay: 30_000, jobId: `reconcile:${data.customerMessageId}:${data.attemptNumber}` }
    );
  } else {
    // Evaluate retry eligibility via existing dlrPolicyService
    const policy = await dlrPolicyService.resolveEffectivePolicy(data.customerId, null, null);
    if (policy.enrolled && policy.retryEnabled && data.attemptNumber < policy.maxAttempts) {
      const backoffDelay = Math.min(30_000, Math.pow(2, data.attemptNumber) * 1500);
      await enqueueJob(
        QUEUE_NAMES.SMS_RETRY,
        "retry-sms",
        {
          dlrRetryJobId: `bullmq:${data.customerMessageId}:${data.attemptNumber + 1}`,
          customerMessageId: data.customerMessageId,
          customerId: data.customerId,
          attemptNumber: data.attemptNumber + 1,
        } satisfies SmsRetryJobPayload,
        { delay: backoffDelay, jobId: `retry:${data.customerMessageId}:${data.attemptNumber + 1}` }
      );
    }
  }

  if (data.campaignId) {
    await enqueueJob(
      QUEUE_NAMES.REPORTING_ANALYTICS,
      "campaign-progress",
      { campaignId: data.campaignId, type: "CAMPAIGN_PROGRESS" } satisfies ReportingAnalyticsJobPayload,
      { delay: 1000, jobId: `report:cmp:${data.campaignId}:${Math.floor(Date.now() / 2000)}` }
    );
  }

  return { success, messageStatus, supplierMessageId, latencyMs };
}

async function handleBilling(job: Job<BillingJobPayload>) {
  const { customerMessageId, customerId, supplierId, eventType, amount, currency, idempotencyKey, description } = job.data;

  const { duplicate } = await billingAccountingService.recordEvent({
    idempotencyKey,
    customerMessageId,
    customerId,
    supplierId,
    eventType,
    amount,
    currency,
  });

  if (duplicate) {
    return { skipped: "DUPLICATE_BILLING_EVENT", idempotencyKey };
  }

  if (eventType === "CHARGE_CUSTOMER" && amount > 0) {
    await prisma.$transaction(async (tx) => {
      const wallet = await tx.customerWallet.findUnique({ where: { customerId } });
      if (!wallet) return;
      const before = Number(wallet.balance);
      const after = before - amount;
      await tx.customerWallet.update({
        where: { id: wallet.id },
        data: { balance: after },
      });
      await tx.customerWalletTransaction.create({
        data: {
          walletId: wallet.id,
          customerId,
          type: "SMS_DEDUCTION",
          amount,
          currency,
          balanceBefore: before,
          balanceAfter: after,
          referenceId: customerMessageId,
          description: description || `SMS Charge (${customerMessageId})`,
        },
      });
    });
  }

  return { recorded: true, idempotencyKey };
}

async function handleDlrIngestion(job: Job<DlrIngestionJobPayload>) {
  const { customerMessageId, messageId, supplierMessageId, rawStatus, errorCode, rawPayload } = job.data;
  const msg = await prisma.customerMessage.findFirst({
    where: {
      OR: [
        ...(customerMessageId ? [{ id: customerMessageId }] : []),
        ...(messageId ? [{ messageId }] : []),
        ...(supplierMessageId ? [{ supplierMessageId }] : []),
      ],
    },
  });
  if (!msg) return { skipped: "MESSAGE_NOT_FOUND" };

  const normalized = normalizeSupplierDlr(rawStatus, errorCode || undefined);
  const newStatus =
    normalized.normalizedStatus === "DELIVERED"
      ? "DELIVERED"
      : normalized.normalizedStatus === "EXPIRED"
      ? "EXPIRED"
      : "UNDELIVERED";

  // Prevent overwriting DELIVERED with late non-delivered status
  if (msg.status === "DELIVERED" && newStatus !== "DELIVERED") {
    return { skipped: "ALREADY_DELIVERED" };
  }

  await prisma.customerMessage.update({
    where: { id: msg.id },
    data: {
      status: newStatus,
      dlrStatus: normalized.normalizedStatus,
      dlrTimestamp: new Date(),
      dlrPayload: (rawPayload || {}) as any,
      deliveredAt: newStatus === "DELIVERED" ? new Date() : msg.deliveredAt,
    },
  });

  if (newStatus === "DELIVERED") {
    await prisma.dlrRetryJob.updateMany({
      where: { customerMessageId: msg.id, status: "PENDING" },
      data: { status: "CANCELLED", reason: "CANCELLED_ON_DELIVERED_DLR" },
    });
  }

  return { updated: true, status: newStatus };
}

async function handleSmsRetry(job: Job<SmsRetryJobPayload>) {
  const msg = await prisma.customerMessage.findUnique({
    where: { id: job.data.customerMessageId },
    include: { attempts: { select: { supplierId: true } } },
  });
  if (!msg || msg.status === "DELIVERED" || msg.status === "EXPIRED") {
    return { skipped: "TERMINAL_STATE" };
  }

  const excludeSupplierIds = msg.attempts.map((a) => a.supplierId);
  await enqueueJob(
    QUEUE_NAMES.SMS_ROUTING,
    "route-retry",
    {
      customerMessageId: msg.id,
      messageId: msg.messageId,
      customerId: msg.customerId,
      campaignId: msg.campaignId,
      attemptNumber: job.data.attemptNumber,
      excludeSupplierIds,
      reason: "RETRY_AFTER_FAILURE",
    } satisfies SmsRoutingJobPayload,
    { jobId: `route:${msg.id}:${job.data.attemptNumber}` }
  );

  return { retried: true, attemptNumber: job.data.attemptNumber };
}

async function handleReportingAnalytics(job: Job<ReportingAnalyticsJobPayload>) {
  if (!job.data.campaignId) return { ok: true };
  const campaign = await prisma.bulkCampaign.findUnique({ where: { id: job.data.campaignId } });
  if (!campaign) return { skipped: "CAMPAIGN_NOT_FOUND" };

  const groups = await prisma.customerMessage.groupBy({
    by: ["status"],
    where: { campaignId: campaign.id },
    _count: { id: true },
    _sum: { cost: true },
  });

  let queued = 0;
  let processing = 0;
  let submitted = 0;
  let delivered = 0;
  let failed = 0;
  let actualCost = 0;

  for (const g of groups) {
    const c = g._count.id;
    actualCost += Number(g._sum.cost || 0);
    if (g.status === "DELIVERED") delivered += c;
    else if (g.status === "SUBMITTED" || g.status === "SUBMISSION_UNKNOWN") submitted += c;
    else if (["FAILED", "UNDELIVERED", "REJECTED", "EXPIRED"].includes(g.status)) failed += c;
    else if (["PROCESSING", "ROUTED", "SUBMITTING"].includes(g.status)) processing += c;
    else queued += c;
  }

  const isFinished = queued === 0 && processing === 0 && campaign.status !== "PAUSED";
  await prisma.bulkCampaign.update({
    where: { id: campaign.id },
    data: {
      queuedCount: queued,
      processingCount: processing,
      submittedCount: submitted,
      deliveredCount: delivered,
      failedCount: failed,
      actualCost,
      status: isFinished ? "COMPLETED" : campaign.status,
      completedAt: isFinished && !campaign.completedAt ? new Date() : campaign.completedAt,
    },
  });

  return { updatedCampaign: campaign.id, isFinished };
}

async function upsertWorkerHeartbeats() {
  const pid = process.pid;
  const hostname = os.hostname();
  const now = new Date();
  for (const [workerName, stat] of workerStats.entries()) {
    const avgLatencyMs = stat.processed > 0 ? Math.round(stat.totalLatencyMs / stat.processed) : 0;
    await prisma.workerHeartbeat
      .upsert({
        where: { workerName },
        create: {
          workerName,
          queueName: stat.queueName,
          pid,
          hostname,
          concurrency: stat.concurrency,
          status: "ONLINE",
          processedCount: stat.processed,
          failedCount: stat.failed,
          avgLatencyMs,
          lastHeartbeatAt: now,
          startedAt: now,
        },
        update: {
          pid,
          hostname,
          concurrency: stat.concurrency,
          status: "ONLINE",
          processedCount: stat.processed,
          failedCount: stat.failed,
          avgLatencyMs,
          lastHeartbeatAt: now,
        },
      })
      .catch(() => {});
  }
}

export async function startBullMqWorkers(): Promise<{ started: boolean; reason?: string }> {
  if (!env.REDIS_ENABLED) {
    logger.info("BullMQWorkers", "REDIS_ENABLED=false; skipping BullMQ worker startup");
    return { started: false, reason: "REDIS_DISABLED" };
  }

  const redisUp = await isRedisAvailable();
  if (!redisUp) {
    logger.warn("BullMQWorkers", "Redis unavailable at startup; workers paused until Redis is reachable");
    return { started: false, reason: "REDIS_UNAVAILABLE" };
  }

  if (activeWorkers.length > 0) {
    return { started: true };
  }

  registerWorker("sms-ingress-worker", QUEUE_NAMES.SMS_INGRESS, 15, handleSmsIngress);
  registerWorker("sms-routing-worker", QUEUE_NAMES.SMS_ROUTING, 15, handleSmsRouting);
  registerWorker("supplier-submission-worker", QUEUE_NAMES.SUPPLIER_SUBMISSION, 20, handleSupplierSubmission);
  registerWorker("dlr-ingestion-worker", QUEUE_NAMES.DLR_INGESTION, 20, handleDlrIngestion);
  registerWorker("customer-dlr-notify-worker", QUEUE_NAMES.CUSTOMER_DLR_NOTIFICATION, 10, async () => {
    await dlrRetryEngine.processNotificationOutbox(25, { protocol: "HTTP" });
    return { ok: true };
  });
  registerWorker("sms-retry-worker", QUEUE_NAMES.SMS_RETRY, 10, handleSmsRetry);
  registerWorker("billing-worker", QUEUE_NAMES.BILLING, 10, handleBilling);
  registerWorker("reconciliation-worker", QUEUE_NAMES.RECONCILIATION, 5, async (job) => {
    if (job.data?.mode === "STUCK_OUTBOX") {
      return outboxPublisherService.publishPendingEvents();
    }
    return { reconciled: true };
  });
  registerWorker("reporting-analytics-worker", QUEUE_NAMES.REPORTING_ANALYTICS, 5, handleReportingAnalytics);

  outboxTimer = setInterval(async () => {
    if (isOutboxTickRunning) return;
    isOutboxTickRunning = true;
    try {
      await outboxPublisherService.publishPendingEvents();
    } catch (err: any) {
      logger.error("OutboxPoller", "Publish tick error", { error: err?.message || String(err) });
    } finally {
      isOutboxTickRunning = false;
    }
  }, env.QUEUE_OUTBOX_POLL_INTERVAL_MS);
  outboxTimer.unref();

  await upsertWorkerHeartbeats();
  heartbeatTimer = setInterval(() => {
    void upsertWorkerHeartbeats();
  }, 15_000);
  heartbeatTimer.unref();

  logger.info("BullMQWorkers", `Started ${activeWorkers.length} modular BullMQ workers & outbox publisher`);
  return { started: true };
}

export async function stopBullMqWorkers(): Promise<void> {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  for (const [workerName] of workerStats.entries()) {
    await prisma.workerHeartbeat
      .updateMany({
        where: { workerName },
        data: { status: "STOPPED", lastHeartbeatAt: new Date() },
      })
      .catch(() => {});
  }

  await Promise.allSettled(activeWorkers.map((w) => w.close()));
  activeWorkers.length = 0;
  await closeAllQueues();
  await closeRedisConnections();
  logger.info("BullMQWorkers", "All BullMQ workers stopped gracefully");
}
