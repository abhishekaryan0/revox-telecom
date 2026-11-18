import { Request, Response, NextFunction } from "express";
import { dashboardService } from "./dashboard.service.js";

export const dashboardController = {
  async getSummary(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await dashboardService.getSummary();
      res.json({
        success: true,
        message: "Dashboard summary telemetry loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20;
      const data = await dashboardService.getAuditLogs(limit);
      res.json({
        success: true,
        message: "Audit logs loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getTrafficMonitor(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await dashboardService.getTrafficMonitor();
      res.json({
        success: true,
        message: "Traffic monitor scope loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getSystemHealth(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await dashboardService.getSystemHealth();
      res.json({
        success: true,
        message: "System node health loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },
};
