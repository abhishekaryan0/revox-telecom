import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { invoiceController } from "./invoice.controller.js";

const router = Router();

// Invoices require admin authentication
router.use(authenticate);
router.use(requireRole("SUPER_ADMIN", "ADMIN"));

// 1. KPI Summary (must precede /:id)
router.get("/summary", invoiceController.getSummary);

// 2. Traffic Generation (must precede /:id)
router.post("/generate-from-traffic", invoiceController.generateTraffic);

// 3. List and Manual Create
router.get("/", invoiceController.list);
router.post("/", invoiceController.createManual);

// 4. By ID operations
router.get("/:id", invoiceController.getById);
router.delete("/:id", invoiceController.delete);
router.post("/:id/payments", invoiceController.recordPayment);
router.patch("/:id/status", invoiceController.updateStatus);

export default router;
