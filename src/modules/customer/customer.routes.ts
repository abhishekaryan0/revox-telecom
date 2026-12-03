import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { validate } from "../../middlewares/validate.js";
import { customerController } from "./customer.controller.js";
import {
  createCustomerSchema,
  updateCustomerSchema,
  listCustomersQuerySchema,
  createApiCredentialSchema,
  updateApiConfigSchema,
  allowedIpSchema,
  adjustWalletSchema,
  customerRateSchema,
  updateMessageDlrStatusSchema,
} from "./customer.schema.js";

const router = Router();

// All customer administrative endpoints require authenticated Admin or Super Admin
router.use(authenticate);

// 1. List customers
router.get("/", validate({ query: listCustomersQuerySchema }), customerController.list);

// 2. Create customer
router.post(
  "/",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: createCustomerSchema }),
  customerController.create
);

// Global Customer Collections (must precede /:id)
router.get("/all-credentials", customerController.listAllApiCredentials);
router.get("/gateway-sessions", customerController.listGatewaySessions);
router.get("/all-rates", customerController.listAllRates);
router.get("/all-wallets", customerController.listAllWallets);
router.get("/all-transactions", customerController.listAllTransactions);
router.get("/revenue-analytics", customerController.getRevenueAnalytics);
router.get("/all-messages", customerController.listAllMessages);
router.get("/dlr-callbacks", customerController.listDlrCallbacks);
router.patch(
  "/messages/:messageId/dlr-status",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: updateMessageDlrStatusSchema }),
  customerController.updateMessageDlrStatus
);

// 3. Get customer details
router.get("/:id", customerController.getById);

// 4. Update customer
router.put(
  "/:id",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: updateCustomerSchema }),
  customerController.update
);

// 5. Toggle customer status
router.patch(
  "/:id/status",
  requireRole("SUPER_ADMIN", "ADMIN"),
  customerController.toggleStatus
);

// 6. API Credentials management
router.post(
  "/:id/api-credentials",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: createApiCredentialSchema }),
  customerController.createApiCredential
);

router.get("/:id/api-credentials", customerController.listApiCredentials);

router.post(
  "/:id/api-credentials/:credentialId/revoke",
  requireRole("SUPER_ADMIN", "ADMIN"),
  customerController.revokeApiCredential
);

router.post(
  "/:id/api-credentials/:credentialId/rotate",
  requireRole("SUPER_ADMIN", "ADMIN"),
  customerController.rotateApiCredential
);

// 7. Wallet & Ledger
router.get("/:id/wallet", customerController.getWallet);
router.post(
  "/:id/wallet/adjust",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: adjustWalletSchema }),
  customerController.adjustWallet
);

// 8. Traffic & Messages
router.get("/:id/traffic", customerController.getTraffic);

// 9. Logs & Audit
router.get("/:id/logs", customerController.getLogs);

// 10. API Configuration & IP Whitelist
router.put(
  "/:id/api-configuration",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: updateApiConfigSchema }),
  customerController.updateApiConfig
);

router.post(
  "/:id/allowed-ips",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: allowedIpSchema }),
  customerController.addAllowedIp
);

router.delete(
  "/:id/allowed-ips/:ipId",
  requireRole("SUPER_ADMIN", "ADMIN"),
  customerController.removeAllowedIp
);

// 11. Custom Pricing & Rates
router.post(
  "/:id/rates",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: customerRateSchema }),
  customerController.setRate
);

export default router;
