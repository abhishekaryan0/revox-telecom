import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const VALID_ASSIGNMENT_STATUSES = [
  "OPERATIONAL",
  "NOT_OPERATIONAL",
  "RESERVED",
  "TESTING",
  "HISTORICAL",
  "UNKNOWN",
  "ASSIGNED",
  "RECLAIMED",
  "RETURNED",
  "INACTIVE",
] as const;

export const ELIGIBLE_ROUTING_STATUSES = ["OPERATIONAL", "ASSIGNED"];

export type AssignmentStatus = (typeof VALID_ASSIGNMENT_STATUSES)[number];

export interface ImportCountryInput {
  iso2: string;
  iso3: string;
  countryName: string;
  callingCode: string;
  mcc: string;
  isShared?: boolean;
}

export interface ImportOperatorInput {
  countryIso2: string | null;
  mcc: string;
  mnc: string;
  operatorName: string;
  brandName?: string | null;
  networkName?: string | null;
  networkType?: string;
  assignmentStatus?: string;
  sourceName?: string;
  sourceReference?: string;
}

export interface OperatorImportPayload {
  sourceName?: string;
  sourceReference?: string;
  sourceVersion?: string;
  sourcePublicationDate?: string;
  countries?: ImportCountryInput[];
  operators?: ImportOperatorInput[];
  markMissingAsReclaimed?: boolean;
}

const MCC_REGEX = /^[0-9]{3}$/;
const MNC_REGEX = /^[0-9]{2,3}$/;

export function loadDefaultReferenceDataset(): Required<
  Pick<
    OperatorImportPayload,
    "sourceName" | "sourceReference" | "sourceVersion" | "sourcePublicationDate" | "countries" | "operators"
  >
> {
  // Prefer the full version-controlled prisma/seed-data dataset
  const seedDirCandidates = [
    path.resolve(process.cwd(), "prisma/seed-data"),
    path.resolve(__dirname, "../../../prisma/seed-data"),
  ];
  for (const dir of seedDirCandidates) {
    const cPath = path.join(dir, "countries.json");
    const nPath = path.join(dir, "mobile-networks.json");
    const mPath = path.join(dir, "metadata.json");
    if (fs.existsSync(cPath) && fs.existsSync(nPath)) {
      const countries = JSON.parse(fs.readFileSync(cPath, "utf8"));
      const operators = JSON.parse(fs.readFileSync(nPath, "utf8"));
      const meta = fs.existsSync(mPath) ? JSON.parse(fs.readFileSync(mPath, "utf8")) : {};
      return {
        sourceName: meta.sourceName || "MCC-MNC.org / ITU-T E.212",
        sourceReference: meta.sourceUrl || "https://mcc-mnc.org/downloads",
        sourceVersion: meta.sourceDatasetUpdatedAt || "2026-11-13T08:00:53.677Z",
        sourcePublicationDate: meta.sourceDatasetUpdatedAt || new Date().toISOString(),
        countries,
        operators,
      };
    }
  }

  const fallbackPath = path.join(__dirname, "data", "itu-e212-operator-reference.json");
  if (fs.existsSync(fallbackPath)) {
    return JSON.parse(fs.readFileSync(fallbackPath, "utf8"));
  }
  throw new Error("Operator master reference dataset file not found");
}

function buildAssignmentKey(mcc: string, mnc: string, assignmentStatus: string, operatorName: string): string {
  if (["OPERATIONAL", "ASSIGNED", "RESERVED", "TESTING", "UNKNOWN"].includes(assignmentStatus)) {
    return `${mcc}:${mnc}:${assignmentStatus}`;
  }
  const slug = operatorName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 32);
  return `${mcc}:${mnc}:${assignmentStatus}:${slug}`;
}

export const operatorMasterService = {
  async listCountries(params?: { search?: string; activeOnly?: boolean }) {
    const where: any = {};
    if (params?.activeOnly !== false) {
      where.active = true;
    }

    const countries = await prisma.mobileCountry.findMany({
      where,
      orderBy: { countryName: "asc" },
      include: {
        networks: {
          select: { id: true, mcc: true, isActive: true, assignmentStatus: true },
        },
      },
    });

    const filtered = params?.search?.trim()
      ? countries.filter((c) => {
          const q = params.search!.trim().toLowerCase();
          return (
            c.countryName.toLowerCase().includes(q) ||
            c.iso2.toLowerCase().includes(q) ||
            c.iso3.toLowerCase().includes(q) ||
            c.callingCode.includes(q) ||
            c.mcc.includes(q)
          );
        })
      : countries;

    return filtered.map((c) => {
      const activeOperators = c.networks.filter(
        (n) => n.isActive && ELIGIBLE_ROUTING_STATUSES.includes(n.assignmentStatus)
      );
      const mccs = Array.from(
        new Set([
          ...c.mcc
            .split(",")
            .map((m) => m.trim())
            .filter(Boolean),
          ...activeOperators.map((n) => n.mcc),
        ])
      ).sort();

      return {
        id: c.id,
        countryName: c.countryName,
        iso2: c.iso2,
        iso3: c.iso3,
        callingCode: c.callingCode,
        mcc: c.mcc,
        mccs,
        active: c.active,
        isShared: c.isShared,
        activeOperatorCount: activeOperators.length,
        totalOperatorCount: c.networks.length,
      };
    });
  },

  async getCountryOperators(
    countryId: string,
    params?: {
      search?: string;
      mcc?: string;
      includeInactive?: boolean;
      page?: number;
      limit?: number;
    }
  ) {
    const isSharedLookup = countryId.toUpperCase() === "SHARED";
    let country: any = null;

    if (!isSharedLookup) {
      country = await prisma.mobileCountry.findUnique({ where: { id: countryId } });
      if (!country) {
        throw ApiError.notFound("Selected country not found in operator master database");
      }
    }

    const where: any = isSharedLookup ? { mobileCountryId: null } : { mobileCountryId: countryId };

    if (!params?.includeInactive) {
      where.isActive = true;
      where.assignmentStatus = { in: ELIGIBLE_ROUTING_STATUSES };
    }

    if (params?.mcc && params.mcc.trim() && params.mcc !== "ALL") {
      where.mcc = params.mcc.trim();
    }

    if (params?.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { operatorName: { contains: q, mode: "insensitive" } },
        { brandName: { contains: q, mode: "insensitive" } },
        { networkName: { contains: q, mode: "insensitive" } },
        { mcc: { contains: q } },
        { mnc: { contains: q } },
      ];
    }

    const page = Math.max(1, params?.page || 1);
    const limit = Math.min(500, Math.max(1, params?.limit || 100));
    const skip = (page - 1) * limit;

    const [total, operators, allActiveForCountry] = await Promise.all([
      prisma.mobileNetwork.count({ where }),
      prisma.mobileNetwork.findMany({
        where,
        orderBy: [{ mcc: "asc" }, { mnc: "asc" }, { operatorName: "asc" }],
        skip,
        take: limit,
        include: {
          country: {
            select: { id: true, countryName: true, iso2: true, iso3: true, callingCode: true },
          },
        },
      }),
      prisma.mobileNetwork.findMany({
        where: isSharedLookup
          ? { mobileCountryId: null, isActive: true, assignmentStatus: { in: ELIGIBLE_ROUTING_STATUSES } }
          : { mobileCountryId: countryId, isActive: true, assignmentStatus: { in: ELIGIBLE_ROUTING_STATUSES } },
        select: { mcc: true },
      }),
    ]);

    const availableMccs = Array.from(
      new Set([
        ...(country?.mcc
          ? country.mcc
              .split(",")
              .map((m: string) => m.trim())
              .filter(Boolean)
          : []),
        ...allActiveForCountry.map((o) => o.mcc),
      ])
    ).sort();

    return {
      country: country || {
        id: "SHARED",
        countryName: "Shared International / Non-Geographic (MCC 901)",
        iso2: "XX",
        iso3: "XXX",
        callingCode: "",
        mcc: "901",
        isShared: true,
      },
      availableMccs,
      operators,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  },

  async searchOperators(params?: {
    search?: string;
    mcc?: string;
    mnc?: string;
    countryId?: string;
    assignmentStatus?: string;
    includeInactive?: boolean;
    page?: number;
    limit?: number;
  }) {
    const where: any = {};

    if (params?.countryId && params.countryId !== "ALL") {
      where.mobileCountryId = params.countryId === "SHARED" ? null : params.countryId;
    }

    if (params?.mcc && params.mcc.trim()) {
      where.mcc = params.mcc.trim();
    }
    if (params?.mnc && params.mnc.trim()) {
      where.mnc = params.mnc.trim();
    }

    if (params?.assignmentStatus && params.assignmentStatus !== "ALL") {
      where.assignmentStatus = params.assignmentStatus;
    } else if (!params?.includeInactive) {
      where.isActive = true;
      where.assignmentStatus = { in: ELIGIBLE_ROUTING_STATUSES };
    }

    if (params?.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { operatorName: { contains: q, mode: "insensitive" } },
        { brandName: { contains: q, mode: "insensitive" } },
        { networkName: { contains: q, mode: "insensitive" } },
        { mcc: { contains: q } },
        { mnc: { contains: q } },
      ];
    }

    const page = Math.max(1, params?.page || 1);
    const limit = Math.min(200, Math.max(1, params?.limit || 50));
    const skip = (page - 1) * limit;

    const [total, items] = await Promise.all([
      prisma.mobileNetwork.count({ where }),
      prisma.mobileNetwork.findMany({
        where,
        orderBy: [{ mcc: "asc" }, { mnc: "asc" }, { operatorName: "asc" }],
        skip,
        take: limit,
        include: {
          country: {
            select: { id: true, countryName: true, iso2: true, iso3: true, callingCode: true },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  },

  async toggleOperatorStatus(operatorId: string, isActive: boolean, performedBy?: string) {
    const existing = await prisma.mobileNetwork.findUnique({ where: { id: operatorId } });
    if (!existing) {
      throw ApiError.notFound("Operator master record not found");
    }

    const nextStatus = isActive
      ? "OPERATIONAL"
      : ELIGIBLE_ROUTING_STATUSES.includes(existing.assignmentStatus)
        ? "NOT_OPERATIONAL"
        : existing.assignmentStatus;

    const updated = await prisma.mobileNetwork.update({
      where: { id: operatorId },
      data: {
        isActive,
        status: isActive ? "ACTIVE" : "INACTIVE",
        assignmentStatus: nextStatus,
        sourceName: "ADMIN_OVERRIDE",
        effectiveTo: isActive ? null : new Date(),
      },
      include: { country: true },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: performedBy || null,
          action: "OPERATOR_MASTER_STATUS_CHANGED",
          details: JSON.stringify({
            operatorId,
            mcc: existing.mcc,
            mnc: existing.mnc,
            operatorName: existing.operatorName,
            isActive,
          }),
        },
      })
      .catch(() => {});

    return updated;
  },

  async getSyncStatus() {
    const [
      lastCompletedSync,
      recentSyncs,
      countryCount,
      totalOperators,
      activeOperators,
      reclaimedOrHistorical,
      sharedOperators,
    ] = await Promise.all([
      prisma.operatorMasterSyncLog.findFirst({
        where: { status: "COMPLETED" },
        orderBy: { completedAt: "desc" },
      }),
      prisma.operatorMasterSyncLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.mobileCountry.count({ where: { active: true } }),
      prisma.mobileNetwork.count(),
      prisma.mobileNetwork.count({
        where: { isActive: true, assignmentStatus: { in: ELIGIBLE_ROUTING_STATUSES } },
      }),
      prisma.mobileNetwork.count({
        where: {
          OR: [
            { isActive: false },
            { assignmentStatus: { in: ["NOT_OPERATIONAL", "RECLAIMED", "RETURNED", "HISTORICAL", "INACTIVE", "TESTING", "UNKNOWN"] } },
          ],
        },
      }),
      prisma.mobileNetwork.count({ where: { mobileCountryId: null } }),
    ]);

    return {
      lastSuccessfulSyncAt: lastCompletedSync?.completedAt || null,
      lastSourceName: lastCompletedSync?.sourceName || "MCC-MNC.org / ITU-T E.212",
      lastSourceVersion: lastCompletedSync?.sourceVersion || null,
      stats: {
        countryCount,
        totalOperators,
        activeOperators,
        reclaimedOrHistorical,
        sharedOperators,
      },
      history: recentSyncs,
    };
  },

  async previewImport(payload?: OperatorImportPayload) {
    const defaultData = loadDefaultReferenceDataset();
    const sourceName = payload?.sourceName || defaultData.sourceName;
    const sourceReference = payload?.sourceReference || defaultData.sourceReference;
    const sourceVersion = payload?.sourceVersion || defaultData.sourceVersion;
    const sourcePublicationDate = payload?.sourcePublicationDate || defaultData.sourcePublicationDate;
    const countries = payload?.countries?.length ? payload.countries : defaultData.countries;
    const operators = payload?.operators?.length ? payload.operators : defaultData.operators;

    const existingOperators = await prisma.mobileNetwork.findMany();
    const existingByKey = new Map<string, (typeof existingOperators)[0]>();
    const existingByPlmn = new Map<string, (typeof existingOperators)[0]>();
    for (const op of existingOperators) {
      const key = op.assignmentKey || buildAssignmentKey(op.mcc, op.mnc, op.assignmentStatus, op.operatorName);
      existingByKey.set(key, op);
      if (!existingByPlmn.has(`${op.mcc}:${op.mnc}`)) {
        existingByPlmn.set(`${op.mcc}:${op.mnc}`, op);
      }
    }

    let addedCount = 0;
    let updatedCount = 0;
    let reclaimedCount = 0;
    let unchangedCount = 0;
    const errors: Array<{ index: number; mcc?: string; mnc?: string; message: string }> = [];
    const changes: Array<{
      action: "ADD" | "UPDATE" | "RECLAIM";
      mcc: string;
      mnc: string;
      operatorName: string;
      assignmentStatus: string;
    }> = [];
    const incomingKeys = new Set<string>();

    for (let i = 0; i < operators.length; i++) {
      const op = operators[i]!;
      const mcc = String(op.mcc ?? "").trim();
      const mnc = String(op.mnc ?? "").trim();
      const opName = String(op.operatorName ?? "").trim();
      const status = String(op.assignmentStatus || "OPERATIONAL").trim().toUpperCase();

      if (!MCC_REGEX.test(mcc)) {
        errors.push({ index: i, mcc, mnc, message: `Invalid MCC '${mcc}' (must be 3 numeric digits)` });
        continue;
      }
      if (!MNC_REGEX.test(mnc)) {
        errors.push({ index: i, mcc, mnc, message: `Invalid MNC '${mnc}' (must be 2 or 3 numeric digits)` });
        continue;
      }
      if (!opName) {
        errors.push({ index: i, mcc, mnc, message: "Operator name is required" });
        continue;
      }
      if (!VALID_ASSIGNMENT_STATUSES.includes(status as any)) {
        errors.push({ index: i, mcc, mnc, message: `Invalid assignmentStatus '${status}'` });
        continue;
      }

      const key = buildAssignmentKey(mcc, mnc, status, opName);
      incomingKeys.add(key);

      const existing = existingByKey.get(key) || existingByPlmn.get(`${mcc}:${mnc}`);
      if (!existing) {
        addedCount++;
        if (["RECLAIMED", "RETURNED", "HISTORICAL", "NOT_OPERATIONAL"].includes(status)) {
          reclaimedCount++;
        }
        changes.push({ action: "ADD", mcc, mnc, operatorName: opName, assignmentStatus: status });
      } else if (existing.sourceName === "ADMIN_OVERRIDE") {
        unchangedCount++;
      } else {
        const brandChanged = (existing.brandName || null) !== (op.brandName?.trim() || null);
        const nameChanged = existing.operatorName !== opName;
        const typeChanged = existing.networkType !== (op.networkType || "MOBILE");
        const activeTarget = ELIGIBLE_ROUTING_STATUSES.includes(status) && (op as any).active !== false;
        const activeChanged = existing.isActive !== activeTarget || existing.assignmentStatus !== status;

        if (brandChanged || nameChanged || typeChanged || activeChanged) {
          updatedCount++;
          changes.push({ action: "UPDATE", mcc, mnc, operatorName: opName, assignmentStatus: status });
        } else {
          unchangedCount++;
        }
      }
    }

    if (payload?.markMissingAsReclaimed) {
      for (const existing of existingOperators) {
        const key =
          existing.assignmentKey ||
          buildAssignmentKey(existing.mcc, existing.mnc, existing.assignmentStatus, existing.operatorName);
        if (existing.isActive && !incomingKeys.has(key)) {
          reclaimedCount++;
          changes.push({
            action: "RECLAIM",
            mcc: existing.mcc,
            mnc: existing.mnc,
            operatorName: existing.operatorName,
            assignmentStatus: "RECLAIMED",
          });
        }
      }
    }

    return {
      sourceName,
      sourceReference,
      sourceVersion,
      sourcePublicationDate,
      countriesCount: countries.length,
      totalProcessed: operators.length,
      addedCount,
      updatedCount,
      reclaimedCount,
      unchangedCount,
      errorCount: errors.length,
      errors,
      changesPreview: changes.slice(0, 100),
    };
  },

  async applyImport(payload?: OperatorImportPayload, performedBy?: string) {
    const defaultData = loadDefaultReferenceDataset();
    const sourceName = payload?.sourceName || defaultData.sourceName;
    const sourceReference = payload?.sourceReference || defaultData.sourceReference;
    const sourceVersion = payload?.sourceVersion || defaultData.sourceVersion;
    const pubDate = payload?.sourcePublicationDate
      ? new Date(payload.sourcePublicationDate)
      : new Date(defaultData.sourcePublicationDate);
    const countries = payload?.countries?.length ? payload.countries : defaultData.countries;
    const operators = payload?.operators?.length ? payload.operators : defaultData.operators;

    const preview = await this.previewImport(payload);
    const now = new Date();

    // 1. Batched Country Upsert
    const existingCountries = await prisma.mobileCountry.findMany();
    const countryByIso2 = new Map(existingCountries.map((c) => [c.iso2.toUpperCase(), c]));
    const countriesToCreate: any[] = [];
    const countriesToUpdate: Array<{ id: string; data: any }> = [];

    for (const c of countries) {
      const iso2 = c.iso2.trim().toUpperCase();
      const iso3 = c.iso3.trim().toUpperCase();
      const ex = countryByIso2.get(iso2);
      if (!ex) {
        countriesToCreate.push({
          countryName: c.countryName.trim(),
          iso2,
          iso3,
          callingCode: c.callingCode.trim() || "0",
          mcc: c.mcc.trim() || "000",
          active: true,
          status: "ACTIVE",
          isShared: Boolean(c.isShared),
        });
      } else if (ex.countryName !== c.countryName.trim() || ex.mcc !== c.mcc.trim()) {
        countriesToUpdate.push({
          id: ex.id,
          data: {
            countryName: c.countryName.trim(),
            callingCode: c.callingCode.trim() || ex.callingCode,
            mcc: c.mcc.trim() || ex.mcc,
          },
        });
      }
    }

    if (countriesToCreate.length > 0) {
      await prisma.mobileCountry.createMany({ data: countriesToCreate, skipDuplicates: true });
    }
    for (let i = 0; i < countriesToUpdate.length; i += 20) {
      await Promise.all(
        countriesToUpdate.slice(i, i + 20).map((u) => prisma.mobileCountry.update({ where: { id: u.id }, data: u.data }))
      );
    }

    const allDbCountries = await prisma.mobileCountry.findMany();
    const countryIdByIso2 = new Map(allDbCountries.map((c) => [c.iso2.toUpperCase(), c.id]));

    // 2. Batched MobileNetwork Upsert (preserves historical rows & admin overrides)
    const existingNetworks = await prisma.mobileNetwork.findMany();
    const networkByKey = new Map<string, (typeof existingNetworks)[0]>();
    const networkByPlmn = new Map<string, (typeof existingNetworks)[0]>();
    for (const op of existingNetworks) {
      if (op.assignmentKey) networkByKey.set(op.assignmentKey, op);
      if (!networkByPlmn.has(`${op.mcc}:${op.mnc}`)) {
        networkByPlmn.set(`${op.mcc}:${op.mnc}`, op);
      }
    }

    const incomingKeys = new Set<string>();
    const toCreate: any[] = [];
    const toUpdate: Array<{ id: string; data: any }> = [];
    let addedCount = 0;
    let updatedCount = 0;
    let reclaimedCount = 0;
    let unchangedCount = 0;

    for (const op of operators) {
      const mcc = String(op.mcc ?? "").trim();
      const mnc = String(op.mnc ?? "").trim();
      const opName = String(op.operatorName ?? "").trim();
      const status = String(op.assignmentStatus || "OPERATIONAL").trim().toUpperCase();

      if (!MCC_REGEX.test(mcc) || !MNC_REGEX.test(mnc) || !opName || !VALID_ASSIGNMENT_STATUSES.includes(status as any)) {
        continue;
      }

      const key = buildAssignmentKey(mcc, mnc, status, opName);
      incomingKeys.add(key);

      const mobileCountryId = op.countryIso2 ? countryIdByIso2.get(op.countryIso2.trim().toUpperCase()) || null : null;
      const isActive = ELIGIBLE_ROUTING_STATUSES.includes(status) && (op as any).active !== false;
      const brandName = op.brandName?.trim() || null;
      const networkName = op.networkName?.trim() || brandName;
      const networkType = (op.networkType || "MOBILE").trim().toUpperCase();

      const existing = networkByKey.get(key) || networkByPlmn.get(`${mcc}:${mnc}`);
      if (!existing) {
        toCreate.push({
          mobileCountryId,
          operatorName: opName,
          networkName,
          brandName,
          mcc,
          mnc,
          networkType,
          assignmentStatus: status,
          assignmentKey: key,
          status: isActive ? "ACTIVE" : "INACTIVE",
          isActive,
          sourceName: op.sourceName || sourceName,
          sourceReference: op.sourceReference || sourceReference,
          sourcePublicationDate: pubDate,
          lastVerifiedAt: now,
          effectiveTo: isActive ? null : now,
        });
        addedCount++;
        if (["RECLAIMED", "RETURNED", "HISTORICAL", "NOT_OPERATIONAL"].includes(status)) {
          reclaimedCount++;
        }
      } else if (existing.sourceName === "ADMIN_OVERRIDE") {
        unchangedCount++;
      } else {
        const changed =
          existing.operatorName !== opName ||
          (existing.brandName || null) !== brandName ||
          existing.networkType !== networkType ||
          existing.assignmentStatus !== status ||
          existing.isActive !== isActive ||
          existing.mobileCountryId !== mobileCountryId;

        if (changed) {
          toUpdate.push({
            id: existing.id,
            data: {
              mobileCountryId,
              operatorName: opName,
              networkName,
              brandName,
              networkType,
              assignmentStatus: status,
              assignmentKey: key,
              status: isActive ? "ACTIVE" : "INACTIVE",
              isActive,
              sourceName: op.sourceName || sourceName,
              sourceReference: op.sourceReference || sourceReference,
              sourcePublicationDate: pubDate,
              lastVerifiedAt: now,
              effectiveTo: isActive ? null : existing.effectiveTo || now,
            },
          });
          updatedCount++;
        } else {
          unchangedCount++;
        }
      }
    }

    for (let i = 0; i < toCreate.length; i += 500) {
      await prisma.mobileNetwork.createMany({ data: toCreate.slice(i, i + 500), skipDuplicates: true });
    }
    for (let i = 0; i < toUpdate.length; i += 25) {
      await Promise.all(
        toUpdate.slice(i, i + 25).map((u) => prisma.mobileNetwork.update({ where: { id: u.id }, data: u.data }))
      );
    }

    if (payload?.markMissingAsReclaimed) {
      for (const op of existingNetworks) {
        const key = op.assignmentKey || buildAssignmentKey(op.mcc, op.mnc, op.assignmentStatus, op.operatorName);
        if (op.isActive && !incomingKeys.has(key)) {
          const reclaimedKey = buildAssignmentKey(op.mcc, op.mnc, "RECLAIMED", op.operatorName);
          await prisma.mobileNetwork.update({
            where: { id: op.id },
            data: {
              assignmentStatus: "RECLAIMED",
              assignmentKey: reclaimedKey,
              isActive: false,
              status: "INACTIVE",
              effectiveTo: now,
              lastVerifiedAt: now,
            },
          });
          reclaimedCount++;
        }
      }
    }

    const syncLog = await prisma.operatorMasterSyncLog.create({
      data: {
        sourceName,
        sourceReference,
        sourceVersion,
        status: "COMPLETED",
        totalProcessed: operators.length,
        addedCount,
        updatedCount,
        reclaimedCount,
        unchangedCount,
        errorCount: preview.errorCount,
        errorsJson: preview.errors.length > 0 ? (preview.errors as any) : undefined,
        summaryJson: {
          countriesProcessed: countries.length,
          sourcePublicationDate: pubDate.toISOString(),
        },
        performedBy: performedBy || "SYSTEM",
        completedAt: now,
      },
    });

    return {
      syncLog,
      stats: {
        totalProcessed: operators.length,
        addedCount,
        updatedCount,
        reclaimedCount,
        unchangedCount,
        errorCount: preview.errorCount,
      },
    };
  },
};
