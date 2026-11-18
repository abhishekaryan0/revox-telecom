import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { destinationResolverService } from "./destination-resolver.service.js";
import { routeGroupService } from "./route-group.service.js";

export interface RouteSimulationContext {
  destinationNumber: string;
  customerId?: string;
  senderId?: string;
  messageCategory?: string;
  mcc?: string;
  mnc?: string;
}

export const routingEngineService = {
  async list(filters?: { search?: string; status?: string; policyType?: string; limit?: number }) {
    const where: any = {};
    if (filters?.status && filters.status !== "ALL") {
      where.status = filters.status;
    }
    if (filters?.policyType && filters.policyType !== "ALL") {
      where.policyType = filters.policyType;
    }

    const rules = await prisma.routingRule.findMany({
      where,
      take: filters?.limit || 100,
      orderBy: [{ priority: "asc" }, { createdAt: "desc" }],
      include: {
        targetSupplier: {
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
        targetRouteGroup: {
          include: {
            members: {
              include: {
                supplier: {
                  select: { id: true, code: true, name: true, protocol: true, status: true },
                },
              },
            },
          },
        },
        conditions: true,
      },
    });

    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      return rules.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.ruleCode.toLowerCase().includes(q) ||
          r.targetSupplier?.name.toLowerCase().includes(q) ||
          r.targetRouteGroup?.name.toLowerCase().includes(q) ||
          r.conditions.some((c) => c.value.toLowerCase().includes(q))
      );
    }

    return rules;
  },

  async getById(id: string) {
    const rule = await prisma.routingRule.findUnique({
      where: { id },
      include: {
        targetSupplier: true,
        targetRouteGroup: {
          include: {
            members: {
              include: { supplier: true },
            },
          },
        },
        conditions: true,
      },
    });

    if (!rule) {
      throw ApiError.notFound("Routing rule not found");
    }

    return rule;
  },

  async create(data: {
    name: string;
    description?: string;
    ruleCode?: string;
    policyType?: any;
    targetSupplierId?: string;
    targetRouteGroupId?: string;
    priority?: number;
    supplierBaseCost?: number;
    customerSellingRate?: number;
    currency?: string;
    tpsCeiling?: number;
    status?: any;
    effectiveFrom?: Date | string;
    effectiveTo?: Date | string;
    conditions?: Array<{
      conditionType: string;
      operator?: string;
      value: string;
      logicGate?: string;
    }>;
  }) {
    // Generate unique rule code if not provided e.g. RT-101
    let code = data.ruleCode?.trim().toUpperCase();
    if (!code) {
      const count = await prisma.routingRule.count();
      code = `RULE-${(100 + count + 1).toString()}`;
    }

    const existing = await prisma.routingRule.findUnique({ where: { ruleCode: code } });
    if (existing) {
      throw ApiError.badRequest(`Routing rule code '${code}' is already registered`);
    }

    const cost = Number(data.supplierBaseCost) || 0.0090;
    const rate = Number(data.customerSellingRate) || 0.0140;
    const margin = rate - cost;

    if (!data.targetSupplierId && !data.targetRouteGroupId) {
      throw ApiError.badRequest("Must specify either a target supplier or a target route group");
    }

    return prisma.routingRule.create({
      data: {
        ruleCode: code,
        name: data.name.trim(),
        description: data.description?.trim(),
        policyType: data.policyType || "COUNTRY_BASED",
        targetSupplierId: data.targetSupplierId || null,
        targetRouteGroupId: data.targetRouteGroupId || null,
        priority: data.priority ?? 1,
        supplierBaseCost: cost,
        customerSellingRate: rate,
        grossMargin: margin,
        currency: data.currency || "USD",
        tpsCeiling: data.tpsCeiling || 250,
        status: data.status || "ACTIVE",
        effectiveFrom: data.effectiveFrom ? new Date(data.effectiveFrom) : new Date(),
        effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null,
        conditions: data.conditions && data.conditions.length > 0 ? {
          create: data.conditions.map((c) => ({
            conditionType: c.conditionType,
            operator: c.operator || "EQUALS",
            value: c.value.trim(),
            logicGate: c.logicGate || "AND",
          })),
        } : undefined,
      },
      include: {
        targetSupplier: true,
        targetRouteGroup: true,
        conditions: true,
      },
    });
  },

  async update(id: string, data: {
    name?: string;
    description?: string;
    policyType?: any;
    targetSupplierId?: string | null;
    targetRouteGroupId?: string | null;
    priority?: number;
    supplierBaseCost?: number;
    customerSellingRate?: number;
    currency?: string;
    tpsCeiling?: number;
    status?: any;
    effectiveFrom?: Date | string;
    effectiveTo?: Date | string;
    conditions?: Array<{
      conditionType: string;
      operator?: string;
      value: string;
      logicGate?: string;
    }>;
  }) {
    const existing = await this.getById(id);

    const cost = data.supplierBaseCost !== undefined ? Number(data.supplierBaseCost) : Number(existing.supplierBaseCost);
    const rate = data.customerSellingRate !== undefined ? Number(data.customerSellingRate) : Number(existing.customerSellingRate);
    const margin = rate - cost;

    // Replace conditions if provided
    if (data.conditions) {
      await prisma.routingCondition.deleteMany({ where: { routingRuleId: id } });
    }

    return prisma.routingRule.update({
      where: { id },
      data: {
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() } : {}),
        ...(data.policyType ? { policyType: data.policyType } : {}),
        ...(data.targetSupplierId !== undefined ? { targetSupplierId: data.targetSupplierId } : {}),
        ...(data.targetRouteGroupId !== undefined ? { targetRouteGroupId: data.targetRouteGroupId } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.supplierBaseCost !== undefined ? { supplierBaseCost: cost } : {}),
        ...(data.customerSellingRate !== undefined ? { customerSellingRate: rate } : {}),
        grossMargin: margin,
        ...(data.currency ? { currency: data.currency } : {}),
        ...(data.tpsCeiling !== undefined ? { tpsCeiling: data.tpsCeiling } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(data.effectiveFrom ? { effectiveFrom: new Date(data.effectiveFrom) } : {}),
        ...(data.effectiveTo !== undefined ? { effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null } : {}),
        conditions: data.conditions ? {
          create: data.conditions.map((c) => ({
            conditionType: c.conditionType,
            operator: c.operator || "EQUALS",
            value: c.value.trim(),
            logicGate: c.logicGate || "AND",
          })),
        } : undefined,
      },
      include: {
        targetSupplier: true,
        targetRouteGroup: true,
        conditions: true,
      },
    });
  },

  async delete(id: string) {
    const rule = await this.getById(id);
    await prisma.routingRule.delete({ where: { id } });
    return { id, ruleCode: rule.ruleCode, message: "Routing rule deleted" };
  },

  async toggleStatus(id: string, status: "ACTIVE" | "DISABLED" | "SUSPENDED") {
    return prisma.routingRule.update({
      where: { id },
      data: { status },
      include: {
        targetSupplier: true,
        targetRouteGroup: true,
        conditions: true,
      },
    });
  },

  /**
   * Deterministic Match Evaluation between request and a rule's conditions
   */
  evaluateRuleMatch(rule: any, context: {
    destinationE164: string;
    countryIso2: string;
    mcc: string;
    mnc: string | null;
    customerId?: string;
    senderId?: string;
    category?: string;
  }): boolean {
    if (rule.status !== "ACTIVE") return false;

    // Check effective date range
    const now = new Date();
    if (rule.effectiveFrom && new Date(rule.effectiveFrom) > now) return false;
    if (rule.effectiveTo && new Date(rule.effectiveTo) < now) return false;

    // If no explicit conditions, rule is a catch-all
    if (!rule.conditions || rule.conditions.length === 0) {
      return rule.policyType === "CATCH_ALL";
    }

    // Evaluate logic gates (grouped by logicGate, default AND)
    let isMatched = true;
    for (const cond of rule.conditions) {
      let condPassed = false;
      const type = cond.conditionType.toUpperCase();
      const val = cond.value.trim().toLowerCase();

      if (type === "PREFIX") {
        const cleanVal = cond.value.trim().replace("+", "");
        const cleanDest = context.destinationE164.replace("+", "");
        condPassed = cleanDest.startsWith(cleanVal);
      } else if (type === "COUNTRY") {
        condPassed = context.countryIso2.toLowerCase() === val || val === "all" || val === "*";
      } else if (type === "CUSTOMER_ID") {
        condPassed = context.customerId === cond.value.trim();
      } else if (type === "MCC") {
        condPassed = context.mcc === cond.value.trim();
      } else if (type === "MNC") {
        condPassed = context.mnc === cond.value.trim();
      } else if (type === "SENDER_ID") {
        condPassed = context.senderId?.toLowerCase() === val || val === "*";
      } else if (type === "CATEGORY") {
        condPassed = context.category?.toLowerCase() === val || val === "all";
      } else {
        condPassed = true;
      }

      if (cond.operator === "NOT_EQUALS") {
        condPassed = !condPassed;
      }

      if (cond.logicGate === "OR") {
        isMatched = isMatched || condPassed;
      } else {
        isMatched = isMatched && condPassed;
      }
    }

    return isMatched;
  },

  /**
   * Complete Route Simulation without sending SMS
   */
  async simulate(context: any) {
    const rawDest = context?.destination || context?.destinationNumber || "";
    const resolution = await destinationResolverService.resolve(rawDest);

    // Fetch all active rules
    const rules = await prisma.routingRule.findMany({
      where: { status: "ACTIVE" },
      orderBy: { priority: "asc" },
      include: {
        targetSupplier: true,
        targetRouteGroup: {
          include: {
            members: {
              include: { supplier: true },
            },
          },
        },
        conditions: true,
      },
    });

    const evalContext = {
      destinationE164: resolution.e164,
      countryIso2: resolution.countryIso2,
      mcc: context.mcc || resolution.mcc,
      mnc: context.mnc || resolution.mnc,
      customerId: context.customerId,
      senderId: context.senderId,
      category: context.messageCategory || "OTHER",
    };

    let selectedRule: any = null;
    const matchingRules: any[] = [];

    for (const rule of rules) {
      if (this.evaluateRuleMatch(rule, evalContext)) {
        matchingRules.push({
          ruleCode: rule.ruleCode,
          name: rule.name,
          priority: rule.priority,
          policyType: rule.policyType,
        });
        if (!selectedRule) {
          selectedRule = rule;
        }
      }
    }

    // Identify eligible suppliers
    let selectedSupplier: any = null;
    let selectedRouteGroupInfo: any = null;
    const eligibleSuppliers: any[] = [];
    const excludedSuppliers: any[] = [];

    if (selectedRule) {
      if (selectedRule.targetRouteGroup) {
        const groupSim = await routeGroupService.simulate(selectedRule.targetRouteGroup.id, {
          destinationNumber: resolution.e164,
          customerId: context.customerId,
        });
        selectedRouteGroupInfo = groupSim;
        if (groupSim.selectedSupplier) {
          selectedSupplier = groupSim.selectedSupplier;
        }
      } else if (selectedRule.targetSupplier) {
        const sup = selectedRule.targetSupplier;
        if (sup.status === "ACTIVE") {
          selectedSupplier = {
            supplierId: sup.id,
            supplierCode: sup.code,
            name: sup.name,
            protocol: sup.protocol,
            cost: Number(selectedRule.supplierBaseCost),
            health: sup.connectionStatus === "CONNECTED" ? "HEALTHY" : "DEGRADED",
          };
          eligibleSuppliers.push(selectedSupplier);
        } else {
          excludedSuppliers.push({
            supplierName: sup.name,
            reason: `Supplier status is ${sup.status}`,
          });
        }
      }
    }

    const sellingRate = selectedRule ? Number(selectedRule.customerSellingRate) : 0.0150;
    const supplierCost = selectedSupplier ? Number(selectedSupplier.cost) : selectedRule ? Number(selectedRule.supplierBaseCost) : 0.0100;
    const grossMargin = sellingRate - supplierCost;
    const marginPct = sellingRate > 0 ? (grossMargin / sellingRate) * 100 : 0;

    return {
      simulationStatus: selectedSupplier ? "SUCCESS" : "NO_ROUTE_FOUND",
      destinationResolution: resolution,
      selectedRule: selectedRule ? {
        id: selectedRule.id,
        ruleCode: selectedRule.ruleCode,
        name: selectedRule.name,
        policyType: selectedRule.policyType,
        priority: selectedRule.priority,
        tpsCeiling: selectedRule.tpsCeiling,
      } : null,
      matchingRulesCount: matchingRules.length,
      matchingRules,
      selectedRouteGroup: selectedRouteGroupInfo,
      selectedSupplier,
      financials: {
        customerSellingRate: sellingRate,
        supplierCost,
        grossMargin,
        marginPercentage: Number(marginPct.toFixed(2)),
        currency: selectedRule?.currency || "USD",
      },
      tpsAvailability: selectedSupplier ? "250 TPS Capacity Allocated" : "0 TPS",
    };
  },
};
