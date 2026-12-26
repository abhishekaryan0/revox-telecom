import { Request, Response } from "express";
import { smsService } from "./sms.service.js";
import { bulkSmsService } from "./bulk-sms.service.js";
import { sendSuccess } from "../../utils/api-response.js";
import { ApiError } from "../../utils/api-error.js";

export const smsController = {
  /**
   * POST /api/v1/sms/send
   */
  async sendSms(req: Request, res: Response) {
    const customer = req.customer;
    if (!customer) {
      throw ApiError.unauthorized("Authentication required");
    }

    const to = req.body.to || req.body.destination || req.body.recipient;
    const sender = req.body.sender || req.body.senderId || req.body.from;
    const message = req.body.message || req.body.text || req.body.content;
    const messageCategory = req.body.messageCategory || req.body.category || "TRANSACTIONAL";

    if (!to || !message) {
      throw ApiError.badRequest("Fields 'to' and 'message' (or 'text') are required");
    }

    const clientIp = (
      (req.headers["x-forwarded-for"] as string)?.split(",")[0] ||
      req.socket.remoteAddress ||
      "127.0.0.1"
    ).trim();

    if (req.body.async === true || req.headers["x-async-queue"] === "true") {
      const bulkRes = await bulkSmsService.submitBulk(
        customer,
        {
          recipients: [String(to)],
          message: String(message),
          sender,
          messageCategory,
          campaignName: "Single Async SMS",
          idempotencyKey: req.headers["idempotency-key"]
            ? String(req.headers["idempotency-key"])
            : undefined,
        },
        clientIp
      );
      res.status(202).json(bulkRes);
      return;
    }

    const result = await smsService.sendSms(
      customer,
      { to, sender, message, messageCategory },
      clientIp,
    );
    res.status(200).json(result);
  },

  /**
   * POST /api/v1/sms/bulk
   */
  async sendBulk(req: Request, res: Response) {
    const customer = req.customer;
    if (!customer) {
      throw ApiError.unauthorized("Authentication required");
    }

    const recipients = req.body.recipients || req.body.to;
    const message = req.body.message || req.body.text || req.body.content;
    const sender = req.body.sender || req.body.senderId || req.body.from;
    const messageCategory = req.body.messageCategory || req.body.category || "TRANSACTIONAL";

    if (!Array.isArray(recipients) || !message) {
      throw ApiError.badRequest("Fields 'recipients' (array) and 'message' are required");
    }

    const clientIp = (
      (req.headers["x-forwarded-for"] as string)?.split(",")[0] ||
      req.socket.remoteAddress ||
      "127.0.0.1"
    ).trim();

    const result = await bulkSmsService.submitBulk(
      customer,
      {
        recipients,
        message: String(message),
        sender,
        messageCategory,
        campaignName: req.body.campaignName,
        batchSize: req.body.batchSize,
        idempotencyKey: req.headers["idempotency-key"]
          ? String(req.headers["idempotency-key"])
          : undefined,
      },
      clientIp
    );
    res.status(202).json(result);
  },

  /**
   * GET /api/v1/sms/campaigns/:campaignId
   */
  async getCampaignProgress(req: Request, res: Response) {
    const customer = req.customer;
    if (!customer) {
      throw ApiError.unauthorized("Authentication required");
    }
    const result = await bulkSmsService.getCampaignProgress(
      customer.id,
      String(req.params.campaignId)
    );
    sendSuccess(res, result);
  },

  /**
   * GET /api/v1/sms/:messageId
   */
  async getStatus(req: Request, res: Response) {
    const customer = req.customer;
    if (!customer) {
      throw ApiError.unauthorized("Authentication required");
    }

    const messageId = String(req.params.messageId);
    const result = await smsService.getMessageStatus(customer, messageId);
    sendSuccess(res, result);
  },
};
