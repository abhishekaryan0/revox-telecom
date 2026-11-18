import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { monitoringController } from "./monitoring.controller.js";

const router = Router();

// Monitoring and security routes require authenticated Admin or Super Admin
router.use(authenticate);
router.use(requireRole("SUPER_ADMIN", "ADMIN"));

// 1. API request logs
router.get("/api-logs", monitoringController.getApiLogs);

// 2. SMPP PDU command logs
router.get("/smpp-logs", monitoringController.getSmppLogs);

// 3. Supplier upstream request logs
router.get("/supplier-request-logs", monitoringController.getSupplierRequestLogs);

// 4. System events log
router.get("/system-events", monitoringController.getSystemEvents);

// 5. Admin audit logs
router.get("/audit-logs", monitoringController.getAuditLogs);

// 6. Fraud and anomaly alerts
router.get("/fraud-alerts", monitoringController.getFraudAlerts);
router.post("/fraud-resolve/:id", monitoringController.resolveFraudAlert);
router.post("/fraud-block/:id", monitoringController.blockCustomerIngress);

export default router;
