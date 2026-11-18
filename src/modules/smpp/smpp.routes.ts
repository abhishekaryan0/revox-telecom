import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { validate } from "../../middlewares/validate.js";
import { smppController } from "./smpp.controller.js";
import {
  createSmppAccountSchema,
  updateSmppAccountSchema,
  toggleSmppStatusSchema,
  listSmppAccountsQuerySchema,
  addAllowedIpSchema,
} from "./smpp.schema.js";

const router = Router();

// All customer SMPP management endpoints require authentication
router.use(authenticate);

// 1. Server Listener Status (must precede /:id)
router.get("/server-status", smppController.getServerStatus);

// 2. List SMPP accounts
router.get("/", validate({ query: listSmppAccountsQuerySchema }), smppController.list);

// 3. Create SMPP account (Admin / Super Admin)
router.post(
  "/",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: createSmppAccountSchema }),
  smppController.create
);

// 4. Get SMPP account by ID
router.get("/:id", smppController.getById);

// 5. Update SMPP account
router.put(
  "/:id",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: updateSmppAccountSchema }),
  smppController.update
);

// 6. Toggle status
router.patch(
  "/:id/status",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: toggleSmppStatusSchema }),
  smppController.toggleStatus
);

// 7. Rotate password
router.post(
  "/:id/rotate-password",
  requireRole("SUPER_ADMIN", "ADMIN"),
  smppController.rotatePassword
);

// 8. Soft-delete SMPP account
router.delete(
  "/:id",
  requireRole("SUPER_ADMIN", "ADMIN"),
  smppController.remove
);

// 9. Allowed IPs management
router.post(
  "/:id/allowed-ips",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: addAllowedIpSchema }),
  smppController.addAllowedIp
);

router.delete(
  "/:id/allowed-ips/:ipId",
  requireRole("SUPER_ADMIN", "ADMIN"),
  smppController.removeAllowedIp
);

export default router;
