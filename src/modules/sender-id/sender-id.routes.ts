import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { senderIdController } from "./sender-id.controller.js";

// ==========================================
// 1. SENDER IDS ROUTER
// ==========================================
export const senderIdRouter = Router();

senderIdRouter.use(authenticate);
senderIdRouter.use(requireRole("SUPER_ADMIN", "ADMIN"));

// Summary KPI (Must precede /:id)
senderIdRouter.get("/summary", senderIdController.getSummary);

// List & Create
senderIdRouter.get("/", senderIdController.list);
senderIdRouter.post("/", senderIdController.create);

// Single Sender ID
senderIdRouter.get("/:id", senderIdController.getById);
senderIdRouter.put("/:id", senderIdController.update);
senderIdRouter.patch("/:id/status", senderIdController.updateStatus);
senderIdRouter.delete("/:id", senderIdController.delete);

// Customer Assignments
senderIdRouter.get("/:id/customers", senderIdController.getCustomers);
senderIdRouter.post("/:id/customers", senderIdController.assignCustomer);
senderIdRouter.delete("/:id/customers/:customerId", senderIdController.removeCustomer);

// Usage & Audit Logs
senderIdRouter.get("/:id/usage", senderIdController.getUsage);
senderIdRouter.get("/:id/audit-logs", senderIdController.getAuditLogs);

// ==========================================
// 2. SENDER ID GROUPS ROUTER
// ==========================================
export const senderIdGroupRouter = Router();

senderIdGroupRouter.use(authenticate);
senderIdGroupRouter.use(requireRole("SUPER_ADMIN", "ADMIN"));

senderIdGroupRouter.get("/", senderIdController.listGroups);
senderIdGroupRouter.post("/", senderIdController.createGroup);
senderIdGroupRouter.get("/:id", senderIdController.getGroupById);
senderIdGroupRouter.put("/:id", senderIdController.updateGroup);
senderIdGroupRouter.delete("/:id", senderIdController.deleteGroup);
senderIdGroupRouter.post("/:id/members", senderIdController.addGroupMember);
senderIdGroupRouter.delete("/:id/members/:senderIdId", senderIdController.removeGroupMember);

// ==========================================
// 3. SENDER ID POLICIES ROUTER
// ==========================================
export const senderIdPolicyRouter = Router();

senderIdPolicyRouter.use(authenticate);
senderIdPolicyRouter.use(requireRole("SUPER_ADMIN", "ADMIN"));

senderIdPolicyRouter.get("/", senderIdController.listPolicies);
senderIdPolicyRouter.post("/", senderIdController.createPolicy);
senderIdPolicyRouter.get("/:id", senderIdController.getPolicyById);
senderIdPolicyRouter.put("/:id", senderIdController.updatePolicy);
senderIdPolicyRouter.patch("/:id/status", senderIdController.togglePolicyStatus);
senderIdPolicyRouter.delete("/:id", senderIdController.deletePolicy);
senderIdPolicyRouter.post("/:id/preview", senderIdController.previewPolicy);
