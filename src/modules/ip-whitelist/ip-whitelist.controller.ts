import { Request, Response, NextFunction } from "express";
import { ipWhitelistService } from "./ip-whitelist.service.js";
import {
  createIpWhitelistSchema,
  updateIpWhitelistSchema,
  toggleIpStatusSchema,
  updateCustomerPolicySchema,
  ipWhitelistQuerySchema,
  accessLogQuerySchema,
} from "./ip-whitelist.schema.js";

export const ipWhitelistController = {
  /**
   * GET /api/v1/ip-whitelist
   */
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = ipWhitelistQuerySchema.parse(req.query);
      const result = await ipWhitelistService.listRules(query);
      res.json({
        success: true,
        data: result.rules,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/ip-whitelist
   */
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const body = createIpWhitelistSchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const rule = await ipWhitelistService.createRule(body, adminId);
      res.status(201).json({
        success: true,
        message: "IP address / CIDR subnet added to customer whitelist",
        data: rule,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/ip-whitelist/security-summary
   */
  async getSecuritySummary(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await ipWhitelistService.getSecuritySummary();
      res.json({
        success: true,
        data: summary,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/ip-whitelist/access-logs
   */
  async getAccessLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const query = accessLogQuerySchema.parse(req.query);
      const result = await ipWhitelistService.getAccessLogs(query);
      res.json({
        success: true,
        data: result.logs,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/ip-whitelist/audit-logs
   */
  async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
      const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
      const result = await ipWhitelistService.getAuditLogs(page, limit, customerId);
      res.json({
        success: true,
        data: result.logs,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/ip-whitelist/customers/:customerId
   */
  async getCustomerOverview(req: Request, res: Response, next: NextFunction) {
    try {
      const customerId = String(req.params.customerId);
      const overview = await ipWhitelistService.getCustomerPolicy(customerId);
      const rules = await ipWhitelistService.listRules({
        page: 1,
        limit: 100,
        customerId,
        status: "ALL",
        protocol: "ALL",
      });

      res.json({
        success: true,
        data: {
          ...overview,
          rules: rules.rules,
        },
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/ip-whitelist/customers/:customerId/policy
   */
  async getCustomerPolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const customerId = String(req.params.customerId);
      const overview = await ipWhitelistService.getCustomerPolicy(customerId);
      res.json({
        success: true,
        data: overview,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * PUT /api/v1/ip-whitelist/customers/:customerId/policy
   */
  async updateCustomerPolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const customerId = String(req.params.customerId);
      const body = updateCustomerPolicySchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const policy = await ipWhitelistService.updateCustomerPolicy(customerId, body, adminId);
      res.json({
        success: true,
        message: "Customer security policy updated successfully",
        data: policy,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/ip-whitelist/:id
   */
  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const rule = await ipWhitelistService.getRuleById(id);
      res.json({
        success: true,
        data: rule,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * PUT /api/v1/ip-whitelist/:id
   */
  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const body = updateIpWhitelistSchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const updated = await ipWhitelistService.updateRule(id, body, adminId);
      res.json({
        success: true,
        message: "IP Whitelist rule updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * PATCH /api/v1/ip-whitelist/:id/status
   */
  async toggleStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const body = toggleIpStatusSchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const updated = await ipWhitelistService.toggleRuleStatus(id, body.status, adminId);
      res.json({
        success: true,
        message: `IP rule status changed to ${body.status}`,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * DELETE /api/v1/ip-whitelist/:id
   */
  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const adminId = (req as any).user?.id;
      const result = await ipWhitelistService.deleteRule(id, adminId);
      res.json({
        success: true,
        message: result.message,
        data: { id: result.id },
      });
    } catch (error) {
      next(error);
    }
  },
};
