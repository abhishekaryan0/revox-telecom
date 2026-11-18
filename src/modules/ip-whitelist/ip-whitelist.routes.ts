import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { ipWhitelistController } from "./ip-whitelist.controller.js";

const router = Router();

// All IP Whitelisting endpoints require authentication and ADMIN/SUPER_ADMIN role
router.use(authenticate);
router.use(requireRole("SUPER_ADMIN", "ADMIN"));

// 1. Dashboard Security Summary (must precede /:id)
router.get("/security-summary", ipWhitelistController.getSecuritySummary);

// 2. Access Logs
router.get("/access-logs", ipWhitelistController.getAccessLogs);

// 3. Audit Logs
router.get("/audit-logs", ipWhitelistController.getAuditLogs);

// 4. Customer-specific Policy & Overview (must precede /:id)
router.get("/customers/:customerId/policy", ipWhitelistController.getCustomerPolicy);
router.put("/customers/:customerId/policy", ipWhitelistController.updateCustomerPolicy);
router.get("/customers/:customerId", ipWhitelistController.getCustomerOverview);

// 5. CRUD IP Whitelist Rules
router.get("/", ipWhitelistController.list);
router.post("/", ipWhitelistController.create);
router.get("/:id", ipWhitelistController.getById);
router.put("/:id", ipWhitelistController.update);
router.patch("/:id/status", ipWhitelistController.toggleStatus);
router.delete("/:id", ipWhitelistController.delete);

export default router;
