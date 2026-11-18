import { Request, Response, NextFunction } from "express";
import { monitoringService } from "./monitoring.service.js";

export const monitoringController = {
  async getApiLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
      const search = req.query.search ? String(req.query.search) : undefined;
      const data = await monitoringService.getApiLogs(limit, search);
      res.json({
        success: true,
        message: "API request logs loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getSmppLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
      const search = req.query.search ? String(req.query.search) : undefined;
      const data = await monitoringService.getSmppLogs(limit, search);
      res.json({
        success: true,
        message: "SMPP command PDU logs loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getSupplierRequestLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
      const search = req.query.search ? String(req.query.search) : undefined;
      const data = await monitoringService.getSupplierRequestLogs(limit, search);
      res.json({
        success: true,
        message: "Supplier request logs loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getSystemEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
      const category = req.query.category ? String(req.query.category) : undefined;
      const severity = req.query.severity ? String(req.query.severity) : undefined;
      const search = req.query.search ? String(req.query.search) : undefined;
      const data = await monitoringService.getSystemEvents(limit, category, severity, search);
      res.json({
        success: true,
        message: "System events loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
      const search = req.query.search ? String(req.query.search) : undefined;
      const data = await monitoringService.getAuditLogs(limit, search);
      res.json({
        success: true,
        message: "Audit logs loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getFraudAlerts(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await monitoringService.getFraudAlerts();
      res.json({
        success: true,
        message: "Fraud monitoring alerts loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async resolveFraudAlert(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const userId = (req as any).user?.id;
      const data = await monitoringService.resolveFraudAlert(id, userId);
      res.json({
        success: true,
        message: "Security alert resolved",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async blockCustomerIngress(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const { customerId } = req.body;
      const userId = (req as any).user?.id;
      const data = await monitoringService.blockCustomerIngress(id, customerId, userId);
      res.json({
        success: true,
        message: "Customer ingress blocked",
        data,
      });
    } catch (err) {
      next(err);
    }
  },
};
