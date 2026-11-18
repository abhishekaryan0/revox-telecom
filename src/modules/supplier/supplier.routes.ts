import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { validate } from "../../middlewares/validate.js";
import { supplierController } from "./supplier.controller.js";
import {
  createSupplierSchema,
  updateSupplierSchema,
  toggleSupplierStatusSchema,
  listSuppliersQuerySchema,
  supplierIdParamSchema,
} from "./supplier.schema.js";

const router = Router();

// All supplier endpoints require authentication
router.use(authenticate);

// 1. List suppliers (search, filter, pagination, stats)
router.get("/", validate({ query: listSuppliersQuerySchema }), supplierController.list);

// Supplier Buy Rates
router.get("/all-rates", supplierController.listAllRates);

// 2. Get supplier by ID or Code
router.get("/:id", validate({ params: supplierIdParamSchema }), supplierController.getById);

// 3. Create supplier (Admin or Super Admin only)
router.post(
  "/",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ body: createSupplierSchema }),
  supplierController.create
);

// 4. Update supplier (Admin or Super Admin only)
router.put(
  "/:id",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ params: supplierIdParamSchema, body: updateSupplierSchema }),
  supplierController.update
);

// 5. Toggle supplier status
router.patch(
  "/:id/status",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ params: supplierIdParamSchema, body: toggleSupplierStatusSchema }),
  supplierController.toggleStatus
);

// 6. Delete supplier
router.delete(
  "/:id",
  requireRole("SUPER_ADMIN"),
  validate({ params: supplierIdParamSchema }),
  supplierController.remove
);

// 7. Test connection heartbeat using supplier adapter
router.post(
  "/:id/test-connection",
  requireRole("SUPER_ADMIN", "ADMIN"),
  validate({ params: supplierIdParamSchema }),
  supplierController.testConnection
);

// 8. Fetch balance from upstream carrier
router.get(
  "/:id/balance",
  validate({ params: supplierIdParamSchema }),
  supplierController.getBalance
);

// 9. Fetch supplier logs (request, response & health logs)
router.get(
  "/:id/logs",
  validate({ params: supplierIdParamSchema }),
  supplierController.getLogs
);

export default router;
