import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { networkOverviewController } from "./network-overview.controller.js";

const router = Router();

// Network Overview endpoints require authenticated Admin or Super Admin
router.use(authenticate);
router.use(requireRole("SUPER_ADMIN", "ADMIN"));

// 1. Get full carrier network and peering topology
router.get("/", networkOverviewController.getTopology);

export default router;
