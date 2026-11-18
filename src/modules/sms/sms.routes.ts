import { Router } from "express";
import { authenticateCustomerApiKey } from "../../middlewares/customer-auth.js";
import { smsController } from "./sms.controller.js";

const router = Router();

// Protect all customer SMS endpoints with Customer API Key authentication
router.use(authenticateCustomerApiKey);

// 1. Send SMS
router.post("/send", smsController.sendSms);

// 2. Check Message Status
router.get("/:messageId", smsController.getStatus);

export default router;
