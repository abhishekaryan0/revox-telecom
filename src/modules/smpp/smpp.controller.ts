import { Request, Response } from "express";
import { smppService } from "./smpp.service.js";
import { sendSuccess } from "../../utils/api-response.js";

type SmppParams = { id: string; ipId?: string };

export const smppController = {
  async list(req: Request, res: Response) {
    const result = await smppService.listAccounts(req.query as any);
    sendSuccess(res, result, "Customer SMPP accounts retrieved successfully");
  },

  async getById(req: Request<SmppParams>, res: Response) {
    const result = await smppService.getAccountById(req.params.id);
    sendSuccess(res, result);
  },

  async create(req: Request, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.createAccount(req.body, userId);
    sendSuccess(res, result, "Customer SMPP account provisioned successfully", 201);
  },

  async update(req: Request<SmppParams>, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.updateAccount(req.params.id, req.body, userId);
    sendSuccess(res, result, "Customer SMPP account updated successfully");
  },

  async toggleStatus(req: Request<SmppParams>, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.toggleStatus(req.params.id, req.body.status, userId);
    sendSuccess(res, result, `Customer SMPP account status changed to ${req.body.status}`);
  },

  async rotatePassword(req: Request<SmppParams>, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.rotatePassword(req.params.id, userId);
    sendSuccess(res, result, "SMPP password rotated successfully");
  },

  async remove(req: Request<SmppParams>, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.softDeleteAccount(req.params.id, userId);
    sendSuccess(res, result, "Customer SMPP account removed successfully");
  },

  async addAllowedIp(req: Request<SmppParams>, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.addAllowedIp(req.params.id, req.body, userId);
    sendSuccess(res, result, "Allowed IP added successfully", 201);
  },

  async removeAllowedIp(req: Request<SmppParams>, res: Response) {
    const userId = req.user?.id;
    const result = await smppService.removeAllowedIp(req.params.id, req.params.ipId!, userId);
    sendSuccess(res, result, "Allowed IP removed successfully");
  },

  async getServerStatus(_req: Request, res: Response) {
    const result = await smppService.getServerStatus();
    sendSuccess(res, result, "SMPP server status retrieved");
  },
};
