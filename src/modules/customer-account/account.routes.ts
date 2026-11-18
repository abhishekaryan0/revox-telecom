import { Router } from "express";
import { authenticateCustomerApiKey } from "../../middlewares/customer-auth.js";
import { customerAccountController } from "./account.controller.js";

const router = Router();

// Protect customer account endpoints with Customer API Key
router.use(authenticateCustomerApiKey);

router.get("/balance", customerAccountController.getBalance);
router.get("/profile", customerAccountController.getProfile);

export default router;
