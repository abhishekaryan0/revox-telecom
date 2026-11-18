import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { dashboardController } from "./dashboard.controller.js";

const router = Router();

// Dashboard routes require authenticated Super Admin or Admin
router.use(authenticate);
router.use(requireRole("SUPER_ADMIN", "ADMIN"));

// 1. Get complete dashboard summary and telemetry
router.get("/summary", dashboardController.getSummary);

// 2. Get recent audit logs for system operations / notifications
router.get("/audit-logs", dashboardController.getAuditLogs);

// 3. Get high-frequency traffic monitor scope
router.get("/traffic-monitor", dashboardController.getTrafficMonitor);

// 4. Get system node infrastructure and service health
router.get("/system-health", dashboardController.getSystemHealth);

export default router;
