import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import {
  SenderId,
  SenderApprovalStatus,
  SenderOperationalStatus,
  SenderType,
  SenderMessageCategory,
  SenderAssignmentStatus,
  SenderSupplierCompatibilityStatus,
  SenderSelectionStrategy,
  SenderPolicyStatus,
} from "../../generated/prisma/client.js";
import { senderSelectionEngine } from "./sender-id-selection.engine.js";

export const senderIdService = {
  /**
   * Summary KPI Metrics
   */
  async getSummary() {
    const [total, active, inactive, pendingApproval, suspended, totalGroups, assignments] =
      await Promise.all([
        prisma.senderId.count({ where: { deletedAt: null } }),
        prisma.senderId.count({ where: { deletedAt: null, operationalStatus: "ACTIVE" } }),
        prisma.senderId.count({ where: { deletedAt: null, operationalStatus: "INACTIVE" } }),
        prisma.senderId.count({ where: { deletedAt: null, approvalStatus: "PENDING" } }),
        prisma.senderId.count({
          where: {
            deletedAt: null,
            OR: [{ operationalStatus: "SUSPENDED" }, { approvalStatus: "SUSPENDED" }],
          },
        }),
        prisma.senderIdGroup.count({ where: { status: "ACTIVE" } }),
        prisma.senderIdCustomerAssignment.findMany({
          where: { assignmentStatus: "ACTIVE" },
          distinct: ["customerId"],
          select: { customerId: true },
        }),
      ]);

    return {
      totalSenderIds: total,
      activeSenderIds: active,
      inactiveSenderIds: inactive,
      pendingApprovalSenderIds: pendingApproval,
      suspendedSenderIds: suspended,
      totalGroups,
      assignedCustomersCount: assignments.length,
    };
  },

  /**
   * List Sender IDs with server-side pagination and filters
   */
  async list(options: {
    page?: number;
    limit?: number;
    search?: string;
    countryCode?: string;
    messageCategory?: SenderMessageCategory;
    approvalStatus?: SenderApprovalStatus;
    operationalStatus?: SenderOperationalStatus;
    customerId?: string;
    groupId?: string;
    isProductionEligible?: boolean;
    isTest?: boolean;
  }) {
    const page = Math.max(1, options.page || 1);
    const limit = Math.min(100, options.limit || 20);
    const skip = (page - 1) * limit;

    const where: any = {
      deletedAt: null,
    };

    if (options.search) {
      where.OR = [
        { senderId: { contains: options.search, mode: "insensitive" } },
        { displayName: { contains: options.search, mode: "insensitive" } },
        { registrationReference: { contains: options.search, mode: "insensitive" } },
        { description: { contains: options.search, mode: "insensitive" } },
      ];
    }

    if (options.countryCode && options.countryCode !== "ALL") {
      where.countryCode = options.countryCode;
    }
    if (options.messageCategory && (options.messageCategory as string) !== "ALL") {
      where.messageCategory = options.messageCategory;
    }
    if (options.approvalStatus && (options.approvalStatus as string) !== "ALL") {
      where.approvalStatus = options.approvalStatus;
    }
    if (options.operationalStatus && (options.operationalStatus as string) !== "ALL") {
      where.operationalStatus = options.operationalStatus;
    }
    if (options.isProductionEligible !== undefined) {
      where.isProductionEligible = options.isProductionEligible;
    }
    if (options.isTest !== undefined) {
      where.isTest = options.isTest;
    }

    if (options.customerId) {
      where.customerAssignments = {
        some: {
          customerId: options.customerId,
          assignmentStatus: "ACTIVE",
        },
      };
    }

    if (options.groupId) {
      where.groupMemberships = {
        some: {
          groupId: options.groupId,
        },
      };
    }

    const [items, total] = await Promise.all([
      prisma.senderId.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: "desc" }],
        include: {
          customerAssignments: {
            where: { assignmentStatus: "ACTIVE" },
            include: { customer: { select: { id: true, customerCode: true, displayName: true, companyName: true } } },
          },
          groupMemberships: {
            include: { group: { select: { id: true, name: true, messageCategory: true } } },
          },
          supplierCompatibilities: {
            include: { supplier: { select: { id: true, name: true, code: true } } },
          },
        },
      }),
      prisma.senderId.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    };
  },

  /**
   * Get single Sender ID with full relational context
   */
  async getById(id: string) {
    const item = await prisma.senderId.findFirst({
      where: { id, deletedAt: null },
      include: {
        customerAssignments: {
          include: { customer: { select: { id: true, customerCode: true, displayName: true, companyName: true, country: true } } },
        },
        groupMemberships: {
          include: { group: true },
        },
        supplierCompatibilities: {
          include: { supplier: true },
        },
        policyMemberships: {
          include: { policy: true },
        },
        usages: {
          orderBy: { usageDate: "desc" },
          take: 30,
        },
        auditLogs: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    if (!item) {
      throw ApiError.notFound("Sender ID record not found");
    }

    return item;
  },

  /**
   * Create new Sender ID
   */
  async create(payload: any, adminUserId: string) {
    const cleanSender = payload.senderId.trim().toUpperCase();

    // Check duplicate active identity for same country
    const existing = await prisma.senderId.findFirst({
      where: {
        senderId: cleanSender,
        countryCode: payload.countryCode || null,
        deletedAt: null,
      },
    });

    if (existing) {
      throw ApiError.conflict(
        `Sender ID '${cleanSender}' is already registered for destination country '${payload.countryCode || "GLOBAL"}'`
      );
    }

    // Test-only security enforcement
    let approvalStatus: SenderApprovalStatus = payload.approvalStatus || "PENDING";
    let isProductionEligible = payload.isProductionEligible || false;

    if (payload.isTest) {
      approvalStatus = "TEST_ONLY";
      isProductionEligible = false;
    }

    const newRecord = await prisma.$transaction(async (tx) => {
      const created = await tx.senderId.create({
        data: {
          senderId: cleanSender,
          displayName: payload.displayName || cleanSender,
          description: payload.description || null,
          senderType: payload.senderType || "ALPHANUMERIC",
          countryCode: payload.countryCode || null,
          messageCategory: payload.messageCategory || "OTHER",
          approvalStatus,
          operationalStatus: payload.operationalStatus || "ACTIVE",
          isTest: payload.isTest || false,
          isProductionEligible,
          registrationReference: payload.registrationReference || null,
          approvalDate: payload.approvalDate ? new Date(payload.approvalDate) : null,
          expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : null,
          internalNotes: payload.internalNotes || null,
          createdBy: adminUserId,
        },
      });

      // Customer assignment if provided
      if (payload.customerId) {
        await tx.senderIdCustomerAssignment.create({
          data: {
            senderIdId: created.id,
            customerId: payload.customerId,
            assignmentStatus: "ACTIVE",
            assignedBy: adminUserId,
          },
        });
      }

      // Group enrollment if provided
      if (payload.groupId) {
        await tx.senderIdGroupMember.create({
          data: {
            groupId: payload.groupId,
            senderIdId: created.id,
          },
        });
      }

      // Supplier compatibility if provided
      if (payload.supplierCompatibility && payload.supplierCompatibility.supplierId) {
        await tx.senderIdSupplierCompatibility.create({
          data: {
            senderIdId: created.id,
            supplierId: payload.supplierCompatibility.supplierId,
            countryCode: payload.supplierCompatibility.countryCode || payload.countryCode || null,
            compatibilityStatus: payload.supplierCompatibility.compatibilityStatus || "VERIFIED",
            supplierReference: payload.supplierCompatibility.supplierReference || null,
            notes: payload.supplierCompatibility.notes || null,
            verifiedAt: new Date(),
          },
        });
      }

      // Audit Log
      await tx.senderIdAuditLog.create({
        data: {
          senderIdId: created.id,
          performedBy: adminUserId,
          action: "CREATED",
          newValues: {
            senderId: cleanSender,
            approvalStatus,
            operationalStatus: created.operationalStatus,
            isProductionEligible,
          },
        },
      });

      return created;
    });

    return this.getById(newRecord.id);
  },

  /**
   * Update Sender ID details
   */
  async update(id: string, payload: any, adminUserId: string) {
    const existing = await this.getById(id);

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.senderId.update({
        where: { id },
        data: {
          displayName: payload.displayName !== undefined ? payload.displayName : existing.displayName,
          description: payload.description !== undefined ? payload.description : existing.description,
          senderType: payload.senderType || existing.senderType,
          countryCode: payload.countryCode !== undefined ? payload.countryCode : existing.countryCode,
          messageCategory: payload.messageCategory || existing.messageCategory,
          approvalStatus: payload.approvalStatus || existing.approvalStatus,
          operationalStatus: payload.operationalStatus || existing.operationalStatus,
          isTest: payload.isTest !== undefined ? payload.isTest : existing.isTest,
          isProductionEligible:
            payload.isProductionEligible !== undefined
              ? payload.isProductionEligible
              : existing.isProductionEligible,
          registrationReference:
            payload.registrationReference !== undefined
              ? payload.registrationReference
              : existing.registrationReference,
          approvalDate: payload.approvalDate ? new Date(payload.approvalDate) : existing.approvalDate,
          expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : existing.expiryDate,
          internalNotes: payload.internalNotes !== undefined ? payload.internalNotes : existing.internalNotes,
        },
      });

      await tx.senderIdAuditLog.create({
        data: {
          senderIdId: id,
          performedBy: adminUserId,
          action: "UPDATED",
          previousValues: {
            displayName: existing.displayName,
            approvalStatus: existing.approvalStatus,
            operationalStatus: existing.operationalStatus,
          },
          newValues: payload,
        },
      });

      return res;
    });

    return this.getById(updated.id);
  },

  /**
   * Update Status (Operational or Approval)
   */
  async updateStatus(id: string, payload: any, adminUserId: string) {
    const existing = await this.getById(id);

    const updateData: any = {};
    if (payload.operationalStatus) updateData.operationalStatus = payload.operationalStatus;
    if (payload.approvalStatus) updateData.approvalStatus = payload.approvalStatus;
    if (payload.isProductionEligible !== undefined) updateData.isProductionEligible = payload.isProductionEligible;

    const res = await prisma.$transaction(async (tx) => {
      const updated = await tx.senderId.update({
        where: { id },
        data: updateData,
      });

      await tx.senderIdAuditLog.create({
        data: {
          senderIdId: id,
          performedBy: adminUserId,
          action: "STATUS_CHANGED",
          previousValues: {
            operationalStatus: existing.operationalStatus,
            approvalStatus: existing.approvalStatus,
            isProductionEligible: existing.isProductionEligible,
          },
          newValues: updateData,
        },
      });

      return updated;
    });

    return this.getById(res.id);
  },

  /**
   * Safe Soft Delete Sender ID
   */
  async delete(id: string, adminUserId: string) {
    const existing = await this.getById(id);

    await prisma.$transaction(async (tx) => {
      await tx.senderId.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          operationalStatus: "ARCHIVED",
        },
      });

      await tx.senderIdAuditLog.create({
        data: {
          senderIdId: id,
          performedBy: adminUserId,
          action: "DELETED",
          previousValues: {
            senderId: existing.senderId,
            operationalStatus: existing.operationalStatus,
          },
        },
      });
    });

    return { success: true, message: `Sender ID ${existing.senderId} successfully archived/deleted` };
  },

  /* ---------------- CUSTOMER ASSIGNMENTS ---------------- */

  async getCustomerAssignments(senderIdId: string) {
    return prisma.senderIdCustomerAssignment.findMany({
      where: { senderIdId },
      include: { customer: true },
    });
  },

  async assignCustomer(senderIdId: string, customerId: string, assignmentStatus: SenderAssignmentStatus = "ACTIVE", adminUserId: string) {
    await this.getById(senderIdId);

    const assignment = await prisma.senderIdCustomerAssignment.upsert({
      where: {
        senderIdId_customerId: {
          senderIdId,
          customerId,
        },
      },
      update: {
        assignmentStatus,
        assignedBy: adminUserId,
      },
      create: {
        senderIdId,
        customerId,
        assignmentStatus,
        assignedBy: adminUserId,
      },
      include: {
        customer: true,
      },
    });

    await prisma.senderIdAuditLog.create({
      data: {
        senderIdId,
        performedBy: adminUserId,
        action: "CUSTOMER_ASSIGNED",
        newValues: { customerId, assignmentStatus },
      },
    });

    return assignment;
  },

  async removeCustomerAssignment(senderIdId: string, customerId: string, adminUserId: string) {
    await prisma.senderIdCustomerAssignment.deleteMany({
      where: {
        senderIdId,
        customerId,
      },
    });

    await prisma.senderIdAuditLog.create({
      data: {
        senderIdId,
        performedBy: adminUserId,
        action: "CUSTOMER_UNASSIGNED",
        previousValues: { customerId },
      },
    });

    return { success: true };
  },

  /* ---------------- SENDER GROUPS / POOLS ---------------- */

  async listGroups() {
    return prisma.senderIdGroup.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { id: true, displayName: true, companyName: true } },
        members: {
          include: {
            senderId: {
              select: {
                id: true,
                senderId: true,
                displayName: true,
                countryCode: true,
                messageCategory: true,
                approvalStatus: true,
                operationalStatus: true,
              },
            },
          },
        },
        _count: {
          select: { members: true },
        },
      },
    });
  },

  async createGroup(payload: any) {
    const created = await prisma.$transaction(async (tx) => {
      const group = await tx.senderIdGroup.create({
        data: {
          name: payload.name.trim(),
          description: payload.description || null,
          countryCode: payload.countryCode || null,
          messageCategory: payload.messageCategory || null,
          customerId: payload.customerId || null,
          status: payload.status || "ACTIVE",
        },
      });

      if (payload.initialSenderIdIds && Array.isArray(payload.initialSenderIdIds)) {
        for (const sid of payload.initialSenderIdIds) {
          await tx.senderIdGroupMember.create({
            data: {
              groupId: group.id,
              senderIdId: sid,
            },
          });
        }
      }

      return group;
    });

    return this.getGroupById(created.id);
  },

  async getGroupById(id: string) {
    const group = await prisma.senderIdGroup.findUnique({
      where: { id },
      include: {
        customer: true,
        members: {
          include: {
            senderId: true,
          },
        },
      },
    });

    if (!group) throw ApiError.notFound("Sender ID Group not found");
    return group;
  },

  async updateGroup(id: string, payload: any) {
    await this.getGroupById(id);
    return prisma.senderIdGroup.update({
      where: { id },
      data: {
        name: payload.name !== undefined ? payload.name.trim() : undefined,
        description: payload.description !== undefined ? payload.description : undefined,
        countryCode: payload.countryCode !== undefined ? payload.countryCode : undefined,
        messageCategory: payload.messageCategory !== undefined ? payload.messageCategory : undefined,
        customerId: payload.customerId !== undefined ? payload.customerId : undefined,
        status: payload.status !== undefined ? payload.status : undefined,
      },
    });
  },

  async deleteGroup(id: string) {
    await this.getGroupById(id);
    await prisma.senderIdGroup.delete({ where: { id } });
    return { success: true };
  },

  async addGroupMember(groupId: string, senderIdId: string) {
    await this.getGroupById(groupId);
    await this.getById(senderIdId);

    return prisma.senderIdGroupMember.upsert({
      where: {
        groupId_senderIdId: {
          groupId,
          senderIdId,
        },
      },
      update: {},
      create: {
        groupId,
        senderIdId,
      },
      include: {
        senderId: true,
      },
    });
  },

  async removeGroupMember(groupId: string, senderIdId: string) {
    await prisma.senderIdGroupMember.deleteMany({
      where: {
        groupId,
        senderIdId,
      },
    });
    return { success: true };
  },

  /* ---------------- SELECTION POLICIES ---------------- */

  async listPolicies() {
    return prisma.senderIdSelectionPolicy.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { id: true, displayName: true, companyName: true } },
        group: { select: { id: true, name: true } },
        members: {
          include: {
            senderId: true,
          },
          orderBy: { priority: "asc" },
        },
      },
    });
  },

  async createPolicy(payload: any) {
    const policy = await prisma.$transaction(async (tx) => {
      const created = await tx.senderIdSelectionPolicy.create({
        data: {
          name: payload.name.trim(),
          description: payload.description || null,
          customerId: payload.customerId || null,
          groupId: payload.groupId || null,
          messageCategory: payload.messageCategory || null,
          countryCode: payload.countryCode || null,
          selectionStrategy: payload.selectionStrategy || "ROUND_ROBIN",
          status: payload.status || "ACTIVE",
        },
      });

      if (payload.members && Array.isArray(payload.members)) {
        for (const m of payload.members) {
          await tx.senderIdPolicyMember.create({
            data: {
              policyId: created.id,
              senderIdId: m.senderIdId,
              weight: m.weight || 100,
              priority: m.priority || 1,
              enabled: m.enabled !== undefined ? m.enabled : true,
            },
          });
        }
      }

      return created;
    });

    return this.getPolicyById(policy.id);
  },

  async getPolicyById(id: string) {
    const policy = await prisma.senderIdSelectionPolicy.findUnique({
      where: { id },
      include: {
        customer: true,
        group: true,
        members: {
          include: {
            senderId: {
              include: {
                customerAssignments: true,
                supplierCompatibilities: true,
              },
            },
          },
          orderBy: { priority: "asc" },
        },
      },
    });

    if (!policy) throw ApiError.notFound("Selection policy not found");
    return policy;
  },

  async updatePolicy(id: string, payload: any) {
    await this.getPolicyById(id);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.senderIdSelectionPolicy.update({
        where: { id },
        data: {
          name: payload.name !== undefined ? payload.name.trim() : undefined,
          description: payload.description !== undefined ? payload.description : undefined,
          customerId: payload.customerId !== undefined ? payload.customerId : undefined,
          groupId: payload.groupId !== undefined ? payload.groupId : undefined,
          messageCategory: payload.messageCategory !== undefined ? payload.messageCategory : undefined,
          countryCode: payload.countryCode !== undefined ? payload.countryCode : undefined,
          selectionStrategy: payload.selectionStrategy !== undefined ? payload.selectionStrategy : undefined,
          status: payload.status !== undefined ? payload.status : undefined,
        },
      });

      if (payload.members && Array.isArray(payload.members)) {
        await tx.senderIdPolicyMember.deleteMany({ where: { policyId: id } });
        for (const m of payload.members) {
          await tx.senderIdPolicyMember.create({
            data: {
              policyId: id,
              senderIdId: m.senderIdId,
              weight: m.weight || 100,
              priority: m.priority || 1,
              enabled: m.enabled !== undefined ? m.enabled : true,
            },
          });
        }
      }

      return updated;
    });
  },

  async togglePolicyStatus(id: string) {
    const policy = await this.getPolicyById(id);
    const newStatus = policy.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    return prisma.senderIdSelectionPolicy.update({
      where: { id },
      data: { status: newStatus },
    });
  },

  async deletePolicy(id: string) {
    await this.getPolicyById(id);
    return prisma.senderIdSelectionPolicy.delete({
      where: { id },
    });
  },

  /**
   * Run live preview / simulation of a policy using backend selection logic
   */
  async previewPolicy(policyId: string, iterations = 10, destinationNumber = "8801700000000") {
    const policy = await this.getPolicyById(policyId);
    const derivedCountry = policy.countryCode || senderSelectionEngine.deriveCountryFromNumber(destinationNumber);

    const simulationSteps: { step: number; selectedSenderId: string; reason: string }[] = [];
    const distribution: Record<string, number> = {};

    // Evaluate eligibility for each member
    const eligibilityResults = policy.members.map((m) => {
      const evalRes = senderSelectionEngine.evaluateEligibility(m.senderId, {
        customerId: policy.customerId || "SIMULATION_CUSTOMER",
        destinationNumber,
        countryCode: derivedCountry,
        messageCategory: policy.messageCategory || undefined,
        isProduction: true,
      });

      return {
        member: m,
        isEligible: evalRes.isEligible,
        reasons: evalRes.reasons,
      };
    });

    const eligibleMembers = eligibilityResults.filter((e) => e.isEligible).map((e) => e.member);
    eligibleMembers.forEach((m) => (distribution[m.senderId.senderId] = 0));

    if (eligibleMembers.length === 0) {
      return {
        policy,
        eligibleMembersCount: 0,
        ineligibleReasons: eligibilityResults.map((e) => ({
          senderId: e.member.senderId.senderId,
          reasons: e.reasons,
        })),
        simulationSteps: [],
        distribution: {},
        error: "Configuration Error: No approved, active, production-eligible sender IDs meet criteria for this policy.",
      };
    }

    for (let i = 1; i <= iterations; i++) {
      let chosenMember = eligibleMembers[0];

      if (policy.selectionStrategy === "FIXED") {
        chosenMember = eligibleMembers[0];
      } else if (policy.selectionStrategy === "ROUND_ROBIN") {
        const slot = (i - 1) % eligibleMembers.length;
        chosenMember = eligibleMembers[slot];
      } else if (policy.selectionStrategy === "WEIGHTED") {
        const totalW = eligibleMembers.reduce((sum, m) => sum + (m.weight || 10), 0);
        let rand = Math.floor(Math.random() * totalW);
        for (const m of eligibleMembers) {
          rand -= m.weight || 10;
          if (rand < 0) {
            chosenMember = m;
            break;
          }
        }
      } else if (policy.selectionStrategy === "LEAST_USED") {
        // In simulation, pick identity with least counts so far
        let minC = Infinity;
        for (const m of eligibleMembers) {
          const c = distribution[m.senderId.senderId] || 0;
          if (c < minC) {
            minC = c;
            chosenMember = m;
          }
        }
      }

      const sidString = chosenMember?.senderId?.senderId || eligibleMembers[0]?.senderId?.senderId || "UNKNOWN";
      distribution[sidString] = (distribution[sidString] || 0) + 1;
      simulationSteps.push({
        step: i,
        selectedSenderId: sidString,
        reason: `${policy.selectionStrategy} selected ${sidString}`,
      });
    }

    return {
      policy,
      eligibleMembersCount: eligibleMembers.length,
      ineligibleReasons: eligibilityResults
        .filter((e) => !e.isEligible)
        .map((e) => ({
          senderId: e.member.senderId.senderId,
          reasons: e.reasons,
        })),
      simulationSteps,
      distribution,
    };
  },

  /* ---------------- USAGE & AUDIT ---------------- */

  async getUsage(senderIdId: string) {
    return prisma.senderIdUsage.findMany({
      where: { senderIdId },
      orderBy: { usageDate: "desc" },
      take: 60,
    });
  },

  async getAuditLogs(senderIdId: string) {
    return prisma.senderIdAuditLog.findMany({
      where: { senderIdId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  },

  async recordUsage(
    senderIdId: string,
    customerId: string,
    supplierId: string | null,
    status: "SUBMITTED" | "ACCEPTED" | "DELIVERED" | "FAILED"
  ) {
    const today = new Date();
    const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    const existing = await prisma.senderIdUsage.findFirst({
      where: {
        senderIdId,
        customerId,
        supplierId: supplierId || null,
        usageDate: startOfDay,
      },
    });

    const updateFields: any = {};
    if (status === "SUBMITTED") updateFields.submittedCount = { increment: 1 };
    else if (status === "ACCEPTED") updateFields.acceptedCount = { increment: 1 };
    else if (status === "DELIVERED") updateFields.deliveredCount = { increment: 1 };
    else if (status === "FAILED") updateFields.failedCount = { increment: 1 };

    if (existing) {
      return prisma.senderIdUsage.update({
        where: { id: existing.id },
        data: updateFields,
      });
    } else {
      return prisma.senderIdUsage.create({
        data: {
          senderIdId,
          customerId,
          supplierId,
          usageDate: startOfDay,
          submittedCount: status === "SUBMITTED" ? 1 : 0,
          acceptedCount: status === "ACCEPTED" ? 1 : 0,
          deliveredCount: status === "DELIVERED" ? 1 : 0,
          failedCount: status === "FAILED" ? 1 : 0,
        },
      });
    }
  },
};
