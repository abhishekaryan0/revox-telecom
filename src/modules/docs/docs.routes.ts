import { Router } from "express";
import { docsController } from "./docs.controller.js";

const router = Router();

router.get("/openapi.json", docsController.getOpenApiJson);
router.get("/", docsController.getSwaggerHtml);

export default router;
