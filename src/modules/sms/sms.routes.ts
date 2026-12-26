import { Router } from "express";
import { authenticateCustomerApiKey } from "../../middlewares/customer-auth.js";
import { smsController } from "./sms.controller.js";

const router = Router();

// Protect all customer SMS endpoints with Customer API Key authentication
router.use(authenticateCustomerApiKey);

// 1. Send Single SMS (supports sync or async:true)
router.post("/send", smsController.sendSms);

// 2. Submit Bulk SMS Campaign (202 Accepted + Outbox -> BullMQ)
router.post("/bulk", smsController.sendBulk);

// 3. Check Bulk Campaign Progress
router.get("/campaigns/:campaignId", smsController.getCampaignProgress);

// 4. Check Message Status
router.get("/:messageId", smsController.getStatus);

export default router;
