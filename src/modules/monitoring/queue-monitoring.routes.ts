import { Router, type Request, type Response } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { prisma } from "../../lib/prisma.js";
import { getRedisHealth } from "../../lib/redis.js";
import { getAllQueueMetrics } from "../../queues/queue.registry.js";
import { outboxPublisherService } from "../../queues/outbox-publisher.service.js";
import { parseListQuery } from "../../common/pagination/pagination.validation.js";
import { buildPaginationMeta, buildOrderBy } from "../../common/pagination/pagination.util.js";
import { sendSuccess } from "../../utils/api-response.js";
import { ApiError } from "../../utils/api-error.js";

const router = Router();
router.use(authenticate, requireRole("SUPER_ADMIN", "ADMIN"));

router.get("/queues/overview", async (_req: Request, res: Response) => {
  const [redis, queueMetrics, outbox] = await Promise.all([
    getRedisHealth(),
    getAllQueueMetrics(),
    outboxPublisherService.getOutboxStats(),
  ]);

  sendSuccess(res, {
    redis,
    queues: queueMetrics.queues,
    redisAvailable: queueMetrics.redisAvailable,
    outbox,
  });
});

router.get("/workers/health", async (_req: Request, res: Response) => {
  const workers = await prisma.workerHeartbeat.findMany({
    orderBy: { lastHeartbeatAt: "desc" },
  });
  sendSuccess(res, { workers });
});

router.get("/suppliers/throughput", async (_req: Request, res: Response) => {
  const suppliers = await prisma.supplier.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      code: true,
      name: true,
      protocol: true,
      tpsLimit: true,
      currentTps: true,
      dailyMessageLimitMin: true,
      dailyMessageLimit: true,
      connectionStatus: true,
      latencyMs: true,
    },
    orderBy: { name: "asc" },
  });
  sendSuccess(res, { suppliers });
});

router.get("/campaigns", async (req: Request, res: Response) => {
  const { page, limit, skip, search, status, sortBy, sortOrder } = parseListQuery(req.query as any, {
    allowedSortFields: ["createdAt", "status", "totalSubmitted", "deliveredCount"],
    defaultSortBy: "createdAt",
    defaultSortOrder: "desc",
  });

  const where: any = {};
  if (status && status !== "ALL") {
    where.status = status;
  }
  if (search) {
    where.OR = [
      { campaignCode: { contains: search, mode: "insensitive" } },
      { name: { contains: search, mode: "insensitive" } },
      { customer: { displayName: { contains: search, mode: "insensitive" } } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.bulkCampaign.findMany({
      where,
      skip,
      take: limit,
      orderBy: buildOrderBy(sortBy, sortOrder),
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true } },
      },
    }),
    prisma.bulkCampaign.count({ where }),
  ]);

  sendSuccess(res, {
    items,
    pagination: buildPaginationMeta(page, limit, total),
  });
});

router.post("/campaigns/:campaignId/pause", async (req: Request, res: Response) => {
  const campaign = await prisma.bulkCampaign.findUnique({
    where: { id: String(req.params.campaignId) },
  });
  if (!campaign) throw ApiError.notFound("Campaign not found");

  const updated = await prisma.bulkCampaign.update({
    where: { id: campaign.id },
    data: { status: "PAUSED", pausedAt: new Date() },
  });

  await prisma.auditLog.create({
    data: {
      userId: req.user?.id,
      action: "PAUSE_BULK_CAMPAIGN",
      details: `Paused bulk campaign ${campaign.campaignCode} (${campaign.id})`,
      ipAddress: req.ip,
    },
  });

  sendSuccess(res, updated, "Campaign paused");
});

router.post("/campaigns/:campaignId/resume", async (req: Request, res: Response) => {
  const campaign = await prisma.bulkCampaign.findUnique({
    where: { id: String(req.params.campaignId) },
  });
  if (!campaign) throw ApiError.notFound("Campaign not found");

  const updated = await prisma.bulkCampaign.update({
    where: { id: campaign.id },
    data: { status: "PROCESSING", pausedAt: null },
  });

  await prisma.auditLog.create({
    data: {
      userId: req.user?.id,
      action: "RESUME_BULK_CAMPAIGN",
      details: `Resumed bulk campaign ${campaign.campaignCode} (${campaign.id})`,
      ipAddress: req.ip,
    },
  });

  sendSuccess(res, updated, "Campaign resumed");
});

router.post("/outbox/flush", async (_req: Request, res: Response) => {
  const result = await outboxPublisherService.publishPendingEvents();
  sendSuccess(res, result, "Outbox flush executed");
});

export default router;
