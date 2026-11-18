import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";

export const routeGroupService = {
  async list(filters?: { country?: string; status?: string }) {
    const where: any = {};
    if (filters?.country && filters.country !== "ALL") {
      where.destinationCountry = filters.country;
    }
    if (filters?.status && filters.status !== "ALL") {
      where.status = filters.status;
    }

    return prisma.routeGroup.findMany({
      where,
      orderBy: { groupCode: "asc" },
      include: {
        members: {
          orderBy: { priorityOrder: "asc" },
          include: {
            supplier: {
              select: {
                id: true,
                code: true,
                name: true,
                country: true,
                protocol: true,
                status: true,
                connectionStatus: true,
                tpsLimit: true,
              },
            },
          },
        },
        _count: {
          select: {
            routingRules: true,
          },
        },
      },
    });
  },

  async getById(id: string) {
    const group = await prisma.routeGroup.findUnique({
      where: { id },
      include: {
        members: {
          orderBy: { priorityOrder: "asc" },
          include: {
            supplier: true,
          },
        },
        routingRules: true,
      },
    });

    if (!group) {
      throw ApiError.notFound("Route group not found");
    }

    return group;
  },

  async create(data: {
    name: string;
    description?: string;
    groupCode?: string;
    destinationCountry?: string;
    strategy?: any;
    status?: any;
    defaultFallback?: string;
    members?: Array<{
      supplierId: string;
      priorityOrder?: number;
      trafficWeight?: number;
      supplierCostReference?: number;
      tpsLimit?: number;
      enabled?: boolean;
    }>;
  }) {
    // Generate unique group code if not provided e.g. RG-NP-01 or RG-101
    let code = data.groupCode?.trim().toUpperCase();
    if (!code) {
      const count = await prisma.routeGroup.count();
      code = `RG-${(100 + count + 1).toString()}`;
    }

    const existing = await prisma.routeGroup.findUnique({ where: { groupCode: code } });
    if (existing) {
      throw ApiError.badRequest(`Route group code '${code}' is already registered`);
    }

    return prisma.routeGroup.create({
      data: {
        groupCode: code,
        name: data.name.trim(),
        description: data.description?.trim(),
        destinationCountry: data.destinationCountry?.trim() || "Global",
        strategy: data.strategy || "PRIORITY_FAILOVER",
        status: data.status || "ACTIVE",
        defaultFallback: data.defaultFallback || "NEXT_ELIGIBLE",
        members: data.members && data.members.length > 0 ? {
          create: data.members.map((m, idx) => ({
            supplierId: m.supplierId,
            priorityOrder: m.priorityOrder ?? (idx + 1),
            trafficWeight: m.trafficWeight ?? 100,
            supplierCostReference: m.supplierCostReference ?? 0.0100,
            tpsLimit: m.tpsLimit ?? 100,
            enabled: m.enabled ?? true,
            failoverEligible: true,
            healthStatus: "HEALTHY",
          })),
        } : undefined,
      },
      include: {
        members: {
          include: { supplier: true },
        },
      },
    });
  },

  async update(id: string, data: {
    name?: string;
    description?: string;
    destinationCountry?: string;
    strategy?: any;
    status?: any;
    defaultFallback?: string;
  }) {
    await this.getById(id);

    return prisma.routeGroup.update({
      where: { id },
      data: {
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() } : {}),
        ...(data.destinationCountry ? { destinationCountry: data.destinationCountry.trim() } : {}),
        ...(data.strategy ? { strategy: data.strategy } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(data.defaultFallback !== undefined ? { defaultFallback: data.defaultFallback } : {}),
      },
      include: {
        members: {
          include: { supplier: true },
        },
      },
    });
  },

  async delete(id: string) {
    const group = await this.getById(id);
    if (group.routingRules.length > 0) {
      throw ApiError.badRequest(`Cannot delete route group assigned to ${group.routingRules.length} active routing rule(s)`);
    }

    await prisma.routeGroup.delete({ where: { id } });
    return { id, groupCode: group.groupCode, message: "Route group deleted" };
  },

  // Member Management
  async addMember(groupId: string, data: {
    supplierId: string;
    priorityOrder?: number;
    trafficWeight?: number;
    supplierCostReference?: number;
    tpsLimit?: number;
    enabled?: boolean;
    failoverEligible?: boolean;
  }) {
    await this.getById(groupId);

    // Validate supplier exists
    const supplier = await prisma.supplier.findUnique({ where: { id: data.supplierId } });
    if (!supplier) {
      throw ApiError.notFound("Supplier not found in database");
    }

    const existingMember = await prisma.routeGroupMember.findUnique({
      where: {
        routeGroupId_supplierId: {
          routeGroupId: groupId,
          supplierId: data.supplierId,
        },
      },
    });

    if (existingMember) {
      throw ApiError.badRequest("Supplier is already a member of this route group");
    }

    return prisma.routeGroupMember.create({
      data: {
        routeGroupId: groupId,
        supplierId: data.supplierId,
        priorityOrder: data.priorityOrder ?? 1,
        trafficWeight: data.trafficWeight ?? 100,
        supplierCostReference: data.supplierCostReference ?? 0.0100,
        tpsLimit: data.tpsLimit ?? supplier.tpsLimit ?? 100,
        enabled: data.enabled ?? true,
        failoverEligible: data.failoverEligible ?? true,
        healthStatus: supplier.connectionStatus === "CONNECTED" ? "HEALTHY" : "DEGRADED",
      },
      include: {
        supplier: true,
      },
    });
  },

  async updateMember(groupId: string, memberId: string, data: {
    priorityOrder?: number;
    trafficWeight?: number;
    supplierCostReference?: number;
    tpsLimit?: number;
    enabled?: boolean;
    failoverEligible?: boolean;
  }) {
    return prisma.routeGroupMember.update({
      where: { id: memberId },
      data: {
        ...(data.priorityOrder !== undefined ? { priorityOrder: data.priorityOrder } : {}),
        ...(data.trafficWeight !== undefined ? { trafficWeight: data.trafficWeight } : {}),
        ...(data.supplierCostReference !== undefined ? { supplierCostReference: data.supplierCostReference } : {}),
        ...(data.tpsLimit !== undefined ? { tpsLimit: data.tpsLimit } : {}),
        ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
        ...(data.failoverEligible !== undefined ? { failoverEligible: data.failoverEligible } : {}),
      },
      include: { supplier: true },
    });
  },

  async deleteMember(groupId: string, memberId: string) {
    await prisma.routeGroupMember.delete({
      where: { id: memberId },
    });
    return { memberId, message: "Supplier removed from route group" };
  },

  async toggleMemberStatus(groupId: string, memberId: string, enabled: boolean) {
    return prisma.routeGroupMember.update({
      where: { id: memberId },
      data: { enabled },
      include: { supplier: true },
    });
  },

  async shiftPriority(groupId: string, memberId: string, newPriority: number) {
    return prisma.routeGroupMember.update({
      where: { id: memberId },
      data: { priorityOrder: newPriority },
      include: { supplier: true },
    });
  },

  /**
   * Simulate Route Group Execution
   */
  async simulate(groupId: string, context: { destinationNumber: string; customerId?: string }) {
    const group = await this.getById(groupId);

    const activeMembers = group.members.filter((m) => m.enabled && m.supplier.status === "ACTIVE");
    if (activeMembers.length === 0) {
      return {
        groupCode: group.groupCode,
        groupName: group.name,
        strategy: group.strategy,
        status: "NO_ACTIVE_SUPPLIERS",
        selectedSupplier: null,
        failoverSequence: [],
        reason: "No active or enabled suppliers in this route group",
      };
    }

    // Sort by priority order, then cost
    const sorted = [...activeMembers].sort((a, b) => {
      if (a.priorityOrder !== b.priorityOrder) return a.priorityOrder - b.priorityOrder;
      return Number(a.supplierCostReference) - Number(b.supplierCostReference);
    });

    const primary = sorted[0];

    const tierList = sorted.map((m) => ({
      supplierId: m.supplier.id,
      name: m.supplier.name,
      supplierCode: m.supplier.code,
      protocol: m.supplier.protocol,
      priorityOrder: m.priorityOrder,
      priority: m.priorityOrder,
      weight: m.trafficWeight,
      cost: Number(m.supplierCostReference),
      status: m.healthStatus,
      eligible: m.failoverEligible,
      failoverEligible: m.failoverEligible,
    }));

    return {
      groupCode: group.groupCode,
      groupName: group.name,
      strategy: group.strategy,
      status: "READY",
      selectedSupplier: primary
        ? {
            supplierId: primary.supplier.id,
            supplierCode: primary.supplier.code,
            name: primary.supplier.name,
            protocol: primary.supplier.protocol,
            cost: Number(primary.supplierCostReference),
            priorityOrder: primary.priorityOrder,
            priority: primary.priorityOrder,
            weight: primary.trafficWeight,
            health: primary.healthStatus,
          }
        : null,
      selectionReason: primary
        ? `Selected Priority Tier ${primary.priorityOrder} based on ${group.strategy}`
        : "No active carrier in group",
      tierCascade: tierList,
      failoverSequence: tierList,
    };
  },
};
