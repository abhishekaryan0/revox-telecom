import { Request, Response, NextFunction } from "express";
import { senderIdService } from "./sender-id.service.js";
import {
  createSenderIdSchema,
  updateSenderIdSchema,
  updateSenderStatusSchema,
  querySenderIdsSchema,
  assignCustomerSchema,
  createGroupSchema,
  updateGroupSchema,
  addGroupMemberSchema,
  createPolicySchema,
  updatePolicySchema,
  previewPolicySchema,
} from "./sender-id.schema.js";

const getId = (param: any): string => {
  if (Array.isArray(param)) return param[0] || "";
  return param || "";
};

export const senderIdController = {
  // SUMMARY
  async getSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await senderIdService.getSummary();
      res.json({
        success: true,
        data: summary,
      });
    } catch (err) {
      next(err);
    }
  },

  // LIST SENDER IDS
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = querySenderIdsSchema.parse(req.query);
      const result = await senderIdService.list(query);
      res.json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    } catch (err) {
      next(err);
    }
  },

  // GET BY ID
  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const item = await senderIdService.getById(id);
      res.json({
        success: true,
        data: item,
      });
    } catch (err) {
      next(err);
    }
  },

  // CREATE SENDER ID
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const payload = createSenderIdSchema.parse(req.body);
      const adminUserId = (req as any).user?.id || "SYSTEM_ADMIN";
      const created = await senderIdService.create(payload, adminUserId);
      res.status(201).json({
        success: true,
        message: `Sender ID ${created.senderId} registered successfully`,
        data: created,
      });
    } catch (err) {
      next(err);
    }
  },

  // UPDATE SENDER ID
  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = updateSenderIdSchema.parse(req.body);
      const adminUserId = (req as any).user?.id || "SYSTEM_ADMIN";
      const updated = await senderIdService.update(id, payload, adminUserId);
      res.json({
        success: true,
        message: `Sender ID ${updated.senderId} updated successfully`,
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  },

  // UPDATE STATUS
  async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = updateSenderStatusSchema.parse(req.body);
      const adminUserId = (req as any).user?.id || "SYSTEM_ADMIN";
      const updated = await senderIdService.updateStatus(id, payload, adminUserId);
      res.json({
        success: true,
        message: `Sender ID status updated successfully`,
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  },

  // DELETE SENDER ID
  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const adminUserId = (req as any).user?.id || "SYSTEM_ADMIN";
      const result = await senderIdService.delete(id, adminUserId);
      res.json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  },

  // CUSTOMER ASSIGNMENTS
  async getCustomers(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const assignments = await senderIdService.getCustomerAssignments(id);
      res.json({
        success: true,
        data: assignments,
      });
    } catch (err) {
      next(err);
    }
  },

  async assignCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = assignCustomerSchema.parse(req.body);
      const adminUserId = (req as any).user?.id || "SYSTEM_ADMIN";
      const assignment = await senderIdService.assignCustomer(
        id,
        payload.customerId,
        payload.assignmentStatus,
        adminUserId
      );
      res.status(201).json({
        success: true,
        message: "Customer assigned successfully",
        data: assignment,
      });
    } catch (err) {
      next(err);
    }
  },

  async removeCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const customerId = getId(req.params.customerId);
      const adminUserId = (req as any).user?.id || "SYSTEM_ADMIN";
      await senderIdService.removeCustomerAssignment(id, customerId, adminUserId);
      res.json({
        success: true,
        message: "Customer assignment removed successfully",
      });
    } catch (err) {
      next(err);
    }
  },

  // GROUPS
  async listGroups(req: Request, res: Response, next: NextFunction) {
    try {
      const groups = await senderIdService.listGroups();
      res.json({
        success: true,
        data: groups,
      });
    } catch (err) {
      next(err);
    }
  },

  async createGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const payload = createGroupSchema.parse(req.body);
      const group = await senderIdService.createGroup(payload);
      res.status(201).json({
        success: true,
        message: `Group '${group.name}' created successfully`,
        data: group,
      });
    } catch (err) {
      next(err);
    }
  },

  async getGroupById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const group = await senderIdService.getGroupById(id);
      res.json({
        success: true,
        data: group,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = updateGroupSchema.parse(req.body);
      const updated = await senderIdService.updateGroup(id, payload);
      res.json({
        success: true,
        message: `Group updated successfully`,
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      await senderIdService.deleteGroup(id);
      res.json({
        success: true,
        message: `Group deleted successfully`,
      });
    } catch (err) {
      next(err);
    }
  },

  async addGroupMember(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = addGroupMemberSchema.parse(req.body);
      const member = await senderIdService.addGroupMember(id, payload.senderIdId);
      res.status(201).json({
        success: true,
        message: "Sender ID added to group",
        data: member,
      });
    } catch (err) {
      next(err);
    }
  },

  async removeGroupMember(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const senderIdId = getId(req.params.senderIdId);
      await senderIdService.removeGroupMember(id, senderIdId);
      res.json({
        success: true,
        message: "Sender ID removed from group",
      });
    } catch (err) {
      next(err);
    }
  },

  // POLICIES
  async listPolicies(req: Request, res: Response, next: NextFunction) {
    try {
      const policies = await senderIdService.listPolicies();
      res.json({
        success: true,
        data: policies,
      });
    } catch (err) {
      next(err);
    }
  },

  async createPolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const payload = createPolicySchema.parse(req.body);
      const policy = await senderIdService.createPolicy(payload);
      res.status(201).json({
        success: true,
        message: `Policy '${policy.name}' created successfully`,
        data: policy,
      });
    } catch (err) {
      next(err);
    }
  },

  async getPolicyById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const policy = await senderIdService.getPolicyById(id);
      res.json({
        success: true,
        data: policy,
      });
    } catch (err) {
      next(err);
    }
  },

  async updatePolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = updatePolicySchema.parse(req.body);
      const updated = await senderIdService.updatePolicy(id, payload);
      res.json({
        success: true,
        message: "Policy updated successfully",
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  },

  async togglePolicyStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const updated = await senderIdService.togglePolicyStatus(id);
      res.json({
        success: true,
        message: `Policy status toggled to ${updated.status}`,
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  },

  async deletePolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      await senderIdService.deletePolicy(id);
      res.json({
        success: true,
        message: "Policy deleted successfully",
      });
    } catch (err) {
      next(err);
    }
  },

  async previewPolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const payload = previewPolicySchema.parse(req.body);
      const preview = await senderIdService.previewPolicy(id, payload.iterations, payload.destinationNumber);
      res.json({
        success: true,
        data: preview,
      });
    } catch (err) {
      next(err);
    }
  },

  // USAGE & AUDIT
  async getUsage(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const usage = await senderIdService.getUsage(id);
      res.json({
        success: true,
        data: usage,
      });
    } catch (err) {
      next(err);
    }
  },

  async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const id = getId(req.params.id);
      const logs = await senderIdService.getAuditLogs(id);
      res.json({
        success: true,
        data: logs,
      });
    } catch (err) {
      next(err);
    }
  },
};
