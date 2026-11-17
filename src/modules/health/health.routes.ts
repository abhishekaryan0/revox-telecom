import { Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { sendSuccess } from "../../utils/api-response.js";

const router = Router();

router.get("/", async (_req, res) => {
  let database = "up";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = "down";
  }
  sendSuccess(res, { status: "ok", database, uptime: process.uptime() }, "Revox Telecom API is healthy");
});

export default router;
