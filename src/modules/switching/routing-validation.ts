import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";

export const VALID_POLICY_TYPES = [
  "COUNTRY_BASED",
  "PREFIX_BASED",
  "CUSTOMER_SPECIFIC",
  "OPERATOR_BASED",
  "SENDER_ID_BASED",
  "CATEGORY_BASED",
  "PRIORITY_BASED",
  "CATCH_ALL",
] as const;

export const OPERATOR_CONDITION_TYPE = "OPERATOR_MCC_MNC";
export const VALID_MATCH_MODES = ["EXACT_MCC_MNC", "MCC_ONLY"] as const;
export type OperatorMatchMode = (typeof VALID_MATCH_MODES)[number];

export interface RawRoutingConditionInput {
  conditionType?: string;
  operator?: string;
  value?: string;
  logicGate?: string;
  mobileNetworkId?: string | null;
  mobileNetworkCodeId?: string | null;
  mobileCountryId?: string | null;
  countryId?: string | null;
  mcc?: string | null;
  mnc?: string | null;
  matchMode?: string | null;
  operatorName?: string | null;
  country?: string | null;
  priority?: number;
  isActive?: boolean;
  isEnabled?: boolean;
}

export interface NormalizedRoutingCondition {
  conditionType: string;
  operator: string;
  value: string;
  logicGate: string;
  mobileNetworkId: string | null;
  mobileCountryId: string | null;
  mcc: string | null;
  mnc: string | null;
  mccSnapshot: string | null;
  mncSnapshot: string | null;
  operatorNameSnapshot: string | null;
  matchMode: string | null;
  operatorName: string | null;
  country: string | null;
  priority: number;
  isActive: boolean;
}

const MCC_REGEX = /^[0-9]{3}$/;
const MNC_REGEX = /^[0-9]{2,3}$/;

export async function validateAndNormalizeConditions(
  policyType: string,
  conditions?: RawRoutingConditionInput[]
): Promise<NormalizedRoutingCondition[]> {
  if (!VALID_POLICY_TYPES.includes(policyType as any)) {
    throw ApiError.badRequest(`Unsupported routing policy type '${policyType}'`);
  }

  const list = Array.isArray(conditions) ? conditions : [];

  if (policyType === "OPERATOR_BASED") {
    if (list.length === 0) {
      throw ApiError.badRequest("Operator-Based (MCC-MNC) routing policy requires at least one operator rule");
    }

    // Batch-fetch all referenced master MobileNetwork records (avoids N+1 queries)
    const networkIds = Array.from(
      new Set(
        list
          .map((c) => c.mobileNetworkId || c.mobileNetworkCodeId)
          .filter((id): id is string => Boolean(id && id.trim()))
      )
    );

    const masterNetworksById = new Map<string, any>();
    if (networkIds.length > 0) {
      const masterRecords = await prisma.mobileNetwork.findMany({
        where: { id: { in: networkIds } },
        include: { country: true },
      });
      for (const rec of masterRecords) {
        masterNetworksById.set(rec.id, rec);
      }
    }

    const normalized: NormalizedRoutingCondition[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      const condType = (c.conditionType || OPERATOR_CONDITION_TYPE).trim().toUpperCase();
      if (condType !== OPERATOR_CONDITION_TYPE) {
        throw ApiError.badRequest(
          `Unsupported condition type '${condType}' for OPERATOR_BASED policy; expected '${OPERATOR_CONDITION_TYPE}'`
        );
      }

      const matchMode = ((c.matchMode || "EXACT_MCC_MNC").trim().toUpperCase()) as OperatorMatchMode;
      if (!VALID_MATCH_MODES.includes(matchMode)) {
        throw ApiError.badRequest(
          `Invalid match mode '${c.matchMode}' in rule #${i + 1}: must be EXACT_MCC_MNC or MCC_ONLY`
        );
      }

      const priority = c.priority !== undefined ? Number(c.priority) : i + 1;
      if (!Number.isInteger(priority) || priority < 1) {
        throw ApiError.badRequest(`Match priority in rule #${i + 1} must be a positive integer`);
      }

      const isActive =
        c.isEnabled !== undefined ? Boolean(c.isEnabled) : c.isActive !== undefined ? Boolean(c.isActive) : true;

      const requestedNetId = (c.mobileNetworkId || c.mobileNetworkCodeId || "").trim() || null;
      const requestedCountryId = (c.mobileCountryId || c.countryId || "").trim() || null;

      let resolvedMcc = "";
      let resolvedMnc: string | null = null;
      let resolvedOperatorName: string | null = null;
      let resolvedCountryName: string | null = null;
      let resolvedCountryId: string | null = null;

      if (requestedNetId) {
        // Authoritative lookup from PostgreSQL Operator Master Database (never trust browser MCC/MNC)
        const master = masterNetworksById.get(requestedNetId);
        if (!master) {
          throw ApiError.badRequest(`Selected operator master record '${requestedNetId}' does not exist`);
        }
        if (!master.isActive || !["OPERATIONAL", "ASSIGNED"].includes(master.assignmentStatus)) {
          throw ApiError.badRequest(
            `Operator '${master.operatorName}' (${master.mcc}/${master.mnc}) is ${master.assignmentStatus} / inactive and cannot be selected`
          );
        }
        if (requestedCountryId) {
          if (requestedCountryId.toUpperCase() === "SHARED") {
            if (master.mobileCountryId !== null) {
              throw ApiError.badRequest(
                `Operator '${master.operatorName}' does not belong to Shared International MCCs`
              );
            }
          } else if (master.mobileCountryId !== requestedCountryId) {
            throw ApiError.badRequest(
              `Operator '${master.operatorName}' (${master.mcc}/${master.mnc}) does not belong to the selected country`
            );
          }
        }

        resolvedMcc = master.mcc;
        resolvedMnc = matchMode === "EXACT_MCC_MNC" ? master.mnc : null;
        resolvedOperatorName = master.operatorName;
        resolvedCountryName = master.country?.countryName || "Shared International";
        resolvedCountryId = master.mobileCountryId || null;
      } else {
        // Fallback for direct API / unit-test inputs without master record ID
        const rawMcc = (c.mcc ?? "").trim();
        if (!MCC_REGEX.test(rawMcc)) {
          throw ApiError.badRequest(
            `Invalid MCC '${c.mcc ?? ""}' in rule #${i + 1}: MCC must be exactly 3 numeric digits (e.g. 470)`
          );
        }

        const rawMnc = (c.mnc ?? "").trim();
        if (matchMode === "EXACT_MCC_MNC") {
          if (!rawMnc) {
            throw ApiError.badRequest(
              `MNC is required for Exact MCC + MNC matching in rule #${i + 1} (MCC ${rawMcc})`
            );
          }
          if (!MNC_REGEX.test(rawMnc)) {
            throw ApiError.badRequest(
              `Invalid MNC '${rawMnc}' in rule #${i + 1}: MNC must be exactly 2 or 3 numeric digits (e.g. 01 or 840)`
            );
          }
          resolvedMnc = rawMnc;
        } else {
          if (rawMnc && !MNC_REGEX.test(rawMnc)) {
            throw ApiError.badRequest(
              `Invalid MNC '${rawMnc}' in rule #${i + 1}: MNC must be 2 or 3 numeric digits or empty for MCC_ONLY`
            );
          }
          resolvedMnc = null;
        }

        resolvedMcc = rawMcc;
        resolvedOperatorName = c.operatorName?.trim() || null;
        resolvedCountryName = c.country?.trim() || null;
        resolvedCountryId = requestedCountryId;
      }

      const canonicalValue =
        matchMode === "EXACT_MCC_MNC" ? `${resolvedMcc}-${resolvedMnc}` : `${resolvedMcc}-*`;
      const dedupeKey = `${condType}:${canonicalValue}`;
      if (seenKeys.has(dedupeKey)) {
        throw ApiError.badRequest(
          `Duplicate operator condition (${canonicalValue}, mode ${matchMode}) within the same policy`
        );
      }
      seenKeys.add(dedupeKey);

      normalized.push({
        conditionType: OPERATOR_CONDITION_TYPE,
        operator: "EQUALS",
        value: canonicalValue,
        logicGate: "OR",
        mobileNetworkId: requestedNetId,
        mobileCountryId: resolvedCountryId,
        mcc: resolvedMcc,
        mnc: resolvedMnc,
        mccSnapshot: resolvedMcc,
        mncSnapshot: resolvedMnc,
        operatorNameSnapshot: resolvedOperatorName,
        matchMode,
        operatorName: resolvedOperatorName,
        country: resolvedCountryName,
        priority,
        isActive,
      });
    }

    return normalized;
  }

  // Non-OPERATOR_BASED strategies
  const normalized: NormalizedRoutingCondition[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    const condType = (c.conditionType || "").trim().toUpperCase();
    if (!condType) {
      throw ApiError.badRequest(`Condition type is required in condition #${i + 1}`);
    }
    if (condType === OPERATOR_CONDITION_TYPE) {
      throw ApiError.badRequest(
        `Condition type '${OPERATOR_CONDITION_TYPE}' can only be used with 'OPERATOR_BASED' policy strategy`
      );
    }

    const val = (c.value ?? "").trim();
    if (!val) {
      throw ApiError.badRequest(`Condition value is required for condition '${condType}'`);
    }

    const dedupeKey = `${condType}:${val.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) {
      throw ApiError.badRequest(`Duplicate condition (${condType}: ${val}) within the same policy`);
    }
    seenKeys.add(dedupeKey);

    normalized.push({
      conditionType: condType,
      operator: (c.operator || "EQUALS").trim().toUpperCase(),
      value: val,
      logicGate: (c.logicGate || "AND").trim().toUpperCase(),
      mobileNetworkId: null,
      mobileCountryId: null,
      mcc: null,
      mnc: null,
      mccSnapshot: null,
      mncSnapshot: null,
      operatorNameSnapshot: null,
      matchMode: null,
      operatorName: null,
      country: null,
      priority: c.priority !== undefined && Number(c.priority) >= 1 ? Number(c.priority) : i + 1,
      isActive: c.isActive !== undefined ? Boolean(c.isActive) : true,
    });
  }

  return normalized;
}

export async function validateTargetReferences(
  targetSupplierId?: string | null,
  targetRouteGroupId?: string | null
) {
  if (!targetSupplierId && !targetRouteGroupId) {
    throw ApiError.badRequest("Must specify either an active target supplier or a target route group");
  }

  if (targetSupplierId) {
    const supplier = await prisma.supplier.findUnique({
      where: { id: targetSupplierId },
      select: { id: true, name: true, status: true },
    });
    if (!supplier) {
      throw ApiError.badRequest("Referenced target supplier does not exist");
    }
    if (supplier.status !== "ACTIVE") {
      throw ApiError.badRequest(
        `Target supplier '${supplier.name}' is ${supplier.status}. Only ACTIVE suppliers can be assigned to routing policies.`
      );
    }
  }

  if (targetRouteGroupId) {
    const routeGroup = await prisma.routeGroup.findUnique({
      where: { id: targetRouteGroupId },
      select: { id: true, name: true, status: true },
    });
    if (!routeGroup) {
      throw ApiError.badRequest("Referenced target route group does not exist");
    }
    if (routeGroup.status !== "ACTIVE") {
      throw ApiError.badRequest(
        `Target route group '${routeGroup.name}' is ${routeGroup.status}. Only ACTIVE route groups can be assigned.`
      );
    }
  }
}
