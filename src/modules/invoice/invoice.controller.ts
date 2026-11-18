import { Request, Response, NextFunction } from "express";
import { invoiceService } from "./invoice.service.js";
import {
  createManualInvoiceSchema,
  generateTrafficInvoiceSchema,
  recordInvoicePaymentSchema,
  updateInvoiceStatusSchema,
  listInvoicesQuerySchema,
} from "./invoice.schema.js";

export const invoiceController = {
  /**
   * GET /api/v1/invoices/summary
   */
  async getSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await invoiceService.getInvoiceSummary();
      res.json({
        success: true,
        data: summary,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/invoices
   */
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listInvoicesQuerySchema.parse(req.query);
      const result = await invoiceService.listInvoices(query);
      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/invoices/:id
   */
  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const invoice = await invoiceService.getInvoiceById(id);
      res.json({
        success: true,
        data: invoice,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/invoices
   */
  async createManual(req: Request, res: Response, next: NextFunction) {
    try {
      const body = createManualInvoiceSchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const invoice = await invoiceService.createManualInvoice(body, adminId);
      res.status(201).json({
        success: true,
        message: "Wholesale invoice created successfully",
        data: invoice,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/invoices/generate-from-traffic
   */
  async generateTraffic(req: Request, res: Response, next: NextFunction) {
    try {
      const body = generateTrafficInvoiceSchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const invoice = await invoiceService.generateFromTraffic(body, adminId);
      res.status(201).json({
        success: true,
        message: "Invoice generated from CDR traffic records",
        data: invoice,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/invoices/:id/payments
   */
  async recordPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const body = recordInvoicePaymentSchema.parse(req.body);
      const adminId = (req as any).user?.id;
      const result = await invoiceService.recordPayment(id, body, adminId);
      res.status(201).json({
        success: true,
        message: "Payment remittance recorded successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * PATCH /api/v1/invoices/:id/status
   */
  async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const body = updateInvoiceStatusSchema.parse(req.body);
      const updated = await invoiceService.updateStatus(id, body.status);
      res.json({
        success: true,
        message: `Invoice status changed to ${body.status}`,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * DELETE /api/v1/invoices/:id
   */
  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const result = await invoiceService.deleteInvoice(id);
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
