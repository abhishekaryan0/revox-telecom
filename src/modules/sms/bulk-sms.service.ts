import crypto from "crypto";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { senderSelectionEngine } from "../sender-id/sender-id-selection.engine.js";
import { outboxPublisherService } from "../../queues/outbox-publisher.service.js";
import { QUEUE_NAMES } from "../../queues/queue.constants.js";
import { logger } from "../../utils/logger.js";

export interface BulkSmsRequest {
  recipients: string[];
  message: string;
  sender?: string;
  messageCategory?: string;
  campaignName?: string;
  batchSize?: number;
  idempotencyKey?: string;
}

export const bulkSmsService = {
  /**
   * Accept a bulk SMS request (up to BULK_MAX_MESSAGES_PER_REQUEST),
   * validate recipients & wallet balance, persist in controlled batches
   * with transactional QueueOutboxEvent rows, and return 202 Accepted immediately.
   */
  async submitBulk(customer: any, payload: BulkSmsRequest, clientIp = "127.0.0.1") {
    const cleanMessage = (payload.message || "").trim();
    if (!cleanMessage) {
      throw ApiError.badRequest("Message content cannot be empty");
    }

    if (!Array.isArray(payload.recipients) || payload.recipients.length === 0) {
      throw ApiError.badRequest("Field 'recipients' must be a non-empty array of phone numbers");
    }

    if (payload.recipients.length > env.BULK_MAX_MESSAGES_PER_REQUEST) {
      throw ApiError.badRequest(
        `Bulk request exceeds maximum limit of ${env.BULK_MAX_MESSAGES_PER_REQUEST} recipients per request`
      );
    }

    const batchSize = Math.min(
      Math.max(10, Number(payload.batchSize) || env.BULK_BATCH_SIZE),
      2000
    );

    const isUnicode = /[^\u0000-\u007F]/.test(cleanMessage);
    const encoding = isUnicode ? "UCS2" : "GSM";
    const segmentLength = isUnicode ? 70 : 160;
    const smsCount = Math.ceil(cleanMessage.length / segmentLength) || 1;

    const accepted: Array<{ raw: string; clean: string }> = [];
    const rejected: Array<{ recipient: string; reason: string }> = [];

    for (const raw of payload.recipients) {
      const clean = String(raw || "").trim().replace(/[^0-9]/g, "");
      if (!clean || clean.length < 8 || clean.length > 16) {
        rejected.push({ recipient: String(raw), reason: "INVALID_MSISDN" });
      } else {
        accepted.push({ raw: String(raw), clean });
      }
    }

    if (accepted.length === 0) {
      throw ApiError.badRequest("All destination numbers were rejected as invalid MSISDNs");
    }

    // Resolve sender ID using existing engine on first accepted number
    const originalSender = (payload.sender || customer.displayName || "REVOX").trim().slice(0, 16);
    let effectiveSender = originalSender;
    let selectedSenderRecordId: string | null = null;
    try {
      const selection = await senderSelectionEngine.selectSenderId({
        customerId: customer.id,
        destinationNumber: accepted[0]!.clean,
        messageCategory: (payload.messageCategory as any) || "OTHER",
        requestedSenderId: payload.sender ? payload.sender.trim() : undefined,
        isProduction: false,
      });
      effectiveSender = selection.selectedSenderId;
      selectedSenderRecordId = selection.senderIdRecord.id;
    } catch (err: any) {
      if (payload.sender && err.statusCode === 400) {
        throw err;
      }
    }

    // Estimate rate & check wallet balance/credit ceiling
    const first = accepted[0]!.clean;
    const matchedPrefix = first.startsWith("880")
      ? "880"
      : first.startsWith("977")
      ? "977"
      : first.startsWith("91")
      ? "91"
      : first.startsWith("1")
      ? "1"
      : "DEFAULT";

    const customRate = await prisma.customerRate.findFirst({
      where: { customerId: customer.id, prefix: matchedPrefix },
    });
    const ratePerSms = customRate ? Number(customRate.rate) : matchedPrefix === "880" ? 0.35 : 0.01;
    const estimatedTotalCost = ratePerSms * smsCount * accepted.length;

    const wallet = await prisma.customerWallet.findUnique({
      where: { customerId: customer.id },
    });
    const availableBalance =
      (wallet ? Number(wallet.balance) : 0) +
      Number(customer.creditLimit || 0) -
      (wallet ? Number(wallet.reservedBalance) : 0);

    if (availableBalance < estimatedTotalCost) {
      throw ApiError.badRequest(
        `Insufficient wallet balance (${availableBalance.toFixed(4)}) for estimated bulk cost (${estimatedTotalCost.toFixed(4)})`
      );
    }

    const campaignCode = `CMP-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    const campaign = await prisma.bulkCampaign.create({
      data: {
        campaignCode,
        customerId: customer.id,
        name: payload.campaignName?.trim() || `Bulk Campaign ${campaignCode}`,
        senderId: effectiveSender,
        messageTemplate: cleanMessage,
        status: "QUEUED",
        totalSubmitted: payload.recipients.length,
        acceptedCount: accepted.length,
        rejectedCount: rejected.length,
        queuedCount: accepted.length,
        estimatedCost: estimatedTotalCost,
        batchSize,
        startedAt: new Date(),
      },
    });

    // Insert CustomerMessage + QueueOutboxEvent in controlled batches transactionally
    const nowTs = Date.now().toString(36).toUpperCase();
    for (let offset = 0; offset < accepted.length; offset += batchSize) {
      const slice = accepted.slice(offset, offset + batchSize);
      const messageRows: any[] = [];
      const outboxRows: any[] = [];

      for (let i = 0; i < slice.length; i++) {
        const item = slice[i]!;
        const idx = offset + i;
        const msgUuid = crypto.randomUUID();
        const messageId = `REV-BLK-${nowTs}-${idx.toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString("hex")
          .toUpperCase()}`;
        const idempotencyKey = payload.idempotencyKey
          ? `${payload.idempotencyKey}:${idx}`
          : `${campaign.id}:${idx}`;

        messageRows.push({
          id: msgUuid,
          customerId: customer.id,
          campaignId: campaign.id,
          messageId,
          idempotencyKey,
          sourceChannel: "HTTP_BULK",
          recipient: item.clean,
          senderId: effectiveSender,
          originalSenderId: originalSender,
          selectedSenderId: effectiveSender,
          senderIdRecordId: selectedSenderRecordId,
          content: cleanMessage,
          smsCount,
          encoding,
          status: "QUEUED",
          rate: ratePerSms * smsCount,
          cost: 0,
        });

        outboxRows.push({
          queueName: QUEUE_NAMES.SMS_INGRESS,
          jobName: "process-sms-ingress",
          jobId: `ingress:${messageId}`,
          aggregateType: "CustomerMessage",
          aggregateId: msgUuid,
          status: "PENDING",
          payload: {
            customerMessageId: msgUuid,
            messageId,
            customerId: customer.id,
            campaignId: campaign.id,
            sourceChannel: "HTTP",
            recipient: item.clean,
            senderId: effectiveSender,
            content: cleanMessage,
            smsCount,
            messageCategory: payload.messageCategory || "TRANSACTIONAL",
            attemptNumber: 1,
          },
        });
      }

      await prisma.$transaction([
        prisma.customerMessage.createMany({ data: messageRows, skipDuplicates: true }),
        prisma.queueOutboxEvent.createMany({ data: outboxRows, skipDuplicates: true }),
      ]);
    }

    await prisma.customerApiRequestLog.create({
      data: {
        customerId: customer.id,
        endpoint: "/api/v1/sms/bulk",
        method: "POST",
        statusCode: 202,
        ipAddress: clientIp,
        latencyMs: 0,
        payloadSummary: {
          campaignId: campaign.id,
          campaignCode,
          totalSubmitted: payload.recipients.length,
          acceptedCount: accepted.length,
          rejectedCount: rejected.length,
        },
      },
    });

    // Trigger immediate non-blocking outbox publish (safe if Redis is down; poller recovers it)
    void outboxPublisherService.publishPendingEvents(Math.min(batchSize, env.QUEUE_OUTBOX_BATCH_SIZE));

    logger.info("BulkSmsService", `Accepted bulk campaign ${campaignCode}`, {
      campaignId: campaign.id,
      customerId: customer.id,
      acceptedCount: accepted.length,
      rejectedCount: rejected.length,
    });

    return {
      success: true,
      campaignId: campaign.id,
      campaignCode: campaign.campaignCode,
      status: campaign.status,
      totalSubmitted: campaign.totalSubmitted,
      acceptedCount: campaign.acceptedCount,
      rejectedCount: campaign.rejectedCount,
      rejectedSample: rejected.slice(0, 20),
      estimatedCost: Number(campaign.estimatedCost),
      submittedAt: campaign.createdAt.toISOString(),
    };
  },

  async getCampaignProgress(customerId: string, campaignIdOrCode: string) {
    const campaign = await prisma.bulkCampaign.findFirst({
      where: {
        customerId,
        OR: [{ id: campaignIdOrCode }, { campaignCode: campaignIdOrCode }],
      },
    });

    if (!campaign) {
      throw ApiError.notFound("Campaign not found");
    }

    const statusGroups = await prisma.customerMessage.groupBy({
      by: ["status"],
      where: { campaignId: campaign.id },
      _count: { id: true },
    });

    const counts: Record<string, number> = {};
    for (const g of statusGroups) {
      counts[g.status] = g._count.id;
    }

    const delivered = counts.DELIVERED || 0;
    const failed = (counts.FAILED || 0) + (counts.UNDELIVERED || 0) + (counts.REJECTED || 0) + (counts.EXPIRED || 0);
    const submitted = counts.SUBMITTED || 0;
    const queued = (counts.QUEUED || 0) + (counts.ACCEPTED || 0);
    const processing = (counts.PROCESSING || 0) + (counts.ROUTED || 0) + (counts.SUBMITTING || 0);
    const completed = delivered + failed + submitted;
    const progressPercent =
      campaign.acceptedCount > 0
        ? Math.min(100, Math.round((completed / campaign.acceptedCount) * 100))
        : 100;

    return {
      id: campaign.id,
      campaignCode: campaign.campaignCode,
      name: campaign.name,
      status: campaign.status,
      totalSubmitted: campaign.totalSubmitted,
      acceptedCount: campaign.acceptedCount,
      rejectedCount: campaign.rejectedCount,
      queuedCount: queued,
      processingCount: processing,
      submittedCount: submitted,
      deliveredCount: delivered,
      failedCount: failed,
      progressPercent,
      estimatedCost: Number(campaign.estimatedCost),
      actualCost: Number(campaign.actualCost),
      startedAt: campaign.startedAt,
      completedAt: campaign.completedAt,
      createdAt: campaign.createdAt,
    };
  },
};
