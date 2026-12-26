import crypto from "crypto";
import smpp from "smpp";
import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { encryptCredential, decryptCredential, maskSecret } from "../../utils/crypto.js";
import { getSupplierAdapter } from "./adapters/adapter.factory.js";
import type { ConnectionTestResult } from "./adapters/supplier.adapter.interface.js";
import { parseListQuery } from "../../common/pagination/pagination.validation.js";
import {
  buildPaginationMeta,
  buildDateRangeWhere,
  buildOrderBy,
} from "../../common/pagination/pagination.util.js";
import {
  CreateSupplierInput,
  UpdateSupplierInput,
  ListSuppliersQuery,
} from "./supplier.schema.js";

function parseHostPort(rawUrl: string | null | undefined, fallbackPort: number): { host: string; port: number } {
  const raw = (rawUrl || "").trim();
  if (!raw) return { host: "localhost", port: fallbackPort };
  try {
    const parsed = new URL(raw.includes("://") ? raw : `smpp://${raw}`);
    return {
      host: parsed.hostname || "localhost",
      port: parsed.port ? parseInt(parsed.port, 10) : fallbackPort,
    };
  } catch {
    const [h, p] = raw.split(":");
    return {
      host: h || "localhost",
      port: p && !Number.isNaN(Number(p)) ? parseInt(p, 10) : fallbackPort,
    };
  }
}

async function testSmppConnection(
  host: string,
  port: number,
  systemId: string,
  password: string,
  timeoutMs = 6000
): Promise<ConnectionTestResult> {
  const startTime = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let session: any = null;

    const finish = (res: {
      success: boolean;
      statusCode: number;
      status: "CONNECTED" | "DISCONNECTED" | "DEGRADED";
      message: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        session?.close();
      } catch {
        // ignore
      }
      resolve({ ...res, latencyMs: Date.now() - startTime });
    };

    const timer = setTimeout(() => {
      finish({
        success: false,
        statusCode: 504,
        status: "DISCONNECTED",
        message: `SMPP connection timed out after ${timeoutMs}ms (${host}:${port}).`,
      });
    }, timeoutMs);

    try {
      session = smpp.connect({ url: `smpp://${host}:${port}` }, () => {
        session.bind_transceiver(
          {
            system_id: systemId,
            password,
            interface_version: 0x34,
          },
          (pdu: any) => {
            if (pdu.command_status === 0) {
              try {
                session.unbind(() => {});
              } catch {
                // ignore
              }
              finish({
                success: true,
                statusCode: 200,
                status: "CONNECTED",
                message: `SMPP v3.4 bind_transceiver succeeded (${host}:${port}, system_id=${systemId}).`,
              });
            } else {
              finish({
                success: false,
                statusCode: 401,
                status: "DEGRADED",
                message: `SMPP bind rejected with command_status=0x${Number(pdu.command_status).toString(16)} (${host}:${port}).`,
              });
            }
          }
        );
      });

      session.on("error", (err: any) => {
        finish({
          success: false,
          statusCode: 503,
          status: "DISCONNECTED",
          message: `SMPP TCP error (${host}:${port}): ${err?.message || "Connection failed"}`,
        });
      });
    } catch (err: any) {
      finish({
        success: false,
        statusCode: 503,
        status: "DISCONNECTED",
        message: `SMPP connect failed (${host}:${port}): ${err?.message || "Unknown error"}`,
      });
    }
  });
}

function serializeSupplier(supplier: any) {
  const creds = supplier.credentials && supplier.credentials[0];
  const balance = supplier.balance ? Number(supplier.balance.balance) : 0;
  const giftBalance = supplier.balance ? Number(supplier.balance.giftBalance) : 0;
  const costPerSms = supplier.routes?.[0]?.costPerSms
    ? Number(supplier.routes[0].costPerSms)
    : Number(supplier.metadata?.costPerSms || 0.0095);
  const lowBalanceThreshold = supplier.balance?.lowBalanceThreshold
    ? Number(supplier.balance.lowBalanceThreshold)
    : 100;

  return {
    id: supplier.id,
    code: supplier.code,
    name: supplier.name,
    companyName: supplier.companyName,
    country: supplier.country,
    supportedDestinations: supplier.supportedDestinations || [],
    protocol: supplier.protocol,
    apiBaseUrl: supplier.apiBaseUrl,
    authType: supplier.authMethod,
    status: supplier.status,
    connectionStatus: supplier.connectionStatus,
    defaultCurrency: supplier.defaultCurrency,
    currency: supplier.defaultCurrency,
    costPerSms,
    lowBalanceThreshold,
    tpsLimit: supplier.tpsLimit,
    timeoutMs: supplier.timeoutMs,
    retryCount: supplier.retryCount,
    dlrSupported: supplier.dlrSupported,
    balanceMonitoring: supplier.balanceMonitoring,
    currentTps: supplier.currentTps,
    latencyMs: supplier.latencyMs,
    dailyTraffic: Number(supplier.dailyTraffic || 0),
    dailyMessageLimitMin: supplier.dailyMessageLimitMin ?? null,
    dailyMessageLimit: supplier.dailyMessageLimit ?? null,
    deliverySuccessRate: supplier.deliverySuccessRate,
    defaultSenderId: supplier.defaultSenderId,
    notes: supplier.notes,
    metadata: supplier.metadata,
    balance,
    giftBalance,
    // Masked credentials (NEVER plain secrets)
    username: creds?.username || null,
    apiKey: creds?.encryptedApiKey ? maskSecret(creds.encryptedApiKey) : null,
    hasPassword: Boolean(creds?.encryptedPassword),
    hasApiKey: Boolean(creds?.encryptedApiKey),
    // Connection & endpoint references
    endpoint: supplier.endpoints?.[0]?.path || supplier.apiBaseUrl || null,
    dlrCallbackUrl: supplier.dlrConfiguration?.callbackUrl || null,
    connections: supplier.connections || [],
    endpoints: supplier.endpoints || [],
    routes: supplier.routes || [],
    createdAt: supplier.createdAt,
    updatedAt: supplier.updatedAt,
  };
}

export const supplierService = {
  /**
   * List suppliers with search, filter, pagination, and KPI aggregation
   */
  async list(query: ListSuppliersQuery) {
    const { page, limit, search, protocol, status, country, startDate, endDate, sortBy, sortOrder } = query;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { code: { contains: search, mode: "insensitive" } },
        { companyName: { contains: search, mode: "insensitive" } },
        { country: { contains: search, mode: "insensitive" } },
      ];
    }

    if (protocol !== "ALL") {
      where.protocol = protocol;
    }

    if (status !== "ALL") {
      where.status = status;
    }

    if (country) {
      where.country = { contains: country, mode: "insensitive" };
    }

    const sDate = startDate ? new Date(startDate) : undefined;
    const eDate = endDate ? new Date(endDate) : undefined;
    const dateRange = buildDateRangeWhere(
      sDate && !Number.isNaN(sDate.getTime()) ? sDate : undefined,
      eDate && !Number.isNaN(eDate.getTime()) ? eDate : undefined
    );
    if (dateRange) {
      where.createdAt = dateRange;
    }

    const orderBy = buildOrderBy(sortBy, sortOrder, {
      balance: { balance: { balance: sortOrder } },
    });

    const [suppliers, total, allSuppliersForStats] = await Promise.all([
      prisma.supplier.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          balance: true,
          credentials: { where: { isActive: true }, take: 1 },
          endpoints: true,
          connections: true,
          routes: true,
          dlrConfiguration: true,
        },
      }),
      prisma.supplier.count({ where }),
      prisma.supplier.findMany({
        select: {
          status: true,
          dailyTraffic: true,
          balance: { select: { balance: true } },
        },
      }),
    ]);

    // Aggregate overall KPI stats
    const totalBalance = allSuppliersForStats.reduce(
      (acc, s) => acc + (s.balance ? Number(s.balance.balance) : 0),
      0
    );
    const totalDailyTraffic = allSuppliersForStats.reduce(
      (acc, s) => acc + Number(s.dailyTraffic || 0),
      0
    );
    const activeCount = allSuppliersForStats.filter((s) => s.status === "ACTIVE").length;

    return {
      items: suppliers.map(serializeSupplier),
      pagination: buildPaginationMeta(page, limit, total),
      stats: {
        totalSuppliers: allSuppliersForStats.length,
        activeSuppliers: activeCount,
        totalBalance,
        totalDailyTraffic,
      },
    };
  },

  /**
   * Get single supplier with all relational associations
   */
  async getById(id: string) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        balance: true,
        credentials: { where: { isActive: true } },
        endpoints: true,
        connections: true,
        routes: true,
        rates: { take: 50 },
        dlrConfiguration: true,
        transactions: { take: 10, orderBy: { createdAt: "desc" } },
      },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    return serializeSupplier(supplier);
  },

  /**
   * Create new supplier with credentials, endpoint, balance & connections
   */
  async create(data: CreateSupplierInput, userId?: string) {
    const code =
      data.code?.trim().toUpperCase() ||
      `SUP-${data.name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase()}-${Math.floor(
        10 + Math.random() * 90
      )}`;

    const existing = await prisma.supplier.findUnique({ where: { code } });
    if (existing) {
      throw ApiError.badRequest(`Supplier code ${code} is already in use`);
    }

    // Encrypt secrets at rest
    let encryptedPassData: ReturnType<typeof encryptCredential> | null = null;
    let encryptedKeyData: ReturnType<typeof encryptCredential> | null = null;

    if (data.password) {
      encryptedPassData = encryptCredential(data.password);
    }
    if (data.apiKey) {
      encryptedKeyData = encryptCredential(data.apiKey);
    }

    // Determine host & port from apiBaseUrl
    let host = "localhost";
    let port = data.protocol === "SMPP" ? 2775 : 80;
    if (data.apiBaseUrl) {
      try {
        const parsed = new URL(
          data.apiBaseUrl.startsWith("http") ? data.apiBaseUrl : `http://${data.apiBaseUrl}`
        );
        host = parsed.hostname;
        port = parsed.port ? parseInt(parsed.port, 10) : parsed.protocol === "https:" ? 443 : 80;
      } catch {
        host = data.apiBaseUrl.split(":")[0] || "localhost";
      }
    }

    const created = await prisma.supplier.create({
      data: {
        code,
        name: data.name.trim(),
        companyName: data.companyName?.trim() || null,
        country: data.country.trim(),
        supportedDestinations: data.supportedDestinations || [],
        protocol: data.protocol,
        apiBaseUrl: data.apiBaseUrl?.trim() || null,
        authMethod: data.authType,
        status: data.status,
        defaultCurrency: data.currency,
        tpsLimit: data.tpsLimit,
        dailyMessageLimitMin: data.dailyMessageLimitMin ?? null,
        dailyMessageLimit: data.dailyMessageLimit ?? null,
        timeoutMs: data.timeoutMs,
        retryCount: data.retryCount,
        dlrSupported: data.dlrSupported,
        balanceMonitoring: data.balanceMonitoring,
        defaultSenderId: data.defaultSenderId || "REVOX",
        notes: data.notes?.trim() || null,
        metadata: data.metadata || {},
        createdById: userId,
        balance: {
          create: {
            balance: data.balance || 0,
            currency: data.currency,
          },
        },
        connections: {
          create: {
            name: `${data.name} Primary Interconnect`,
            protocol: data.protocol,
            host,
            port,
            status: "DISCONNECTED",
          },
        },
        endpoints: {
          create: [
            {
              endpointType: "SEND_SMS",
              name: "Send SMS Dispatch",
              httpMethod: "POST",
              path: data.endpoint || "/sms/send",
              timeoutMs: data.timeoutMs,
            },
            {
              endpointType: "GET_BALANCE",
              name: "Balance Query",
              httpMethod: "GET",
              path: "/getbalance",
              timeoutMs: data.timeoutMs,
            },
          ],
        },
        dlrConfiguration: {
          create: {
            mode: "PUSH",
            callbackUrl: data.dlrCallbackUrl || "https://api.revoxtelecom.com/v1/supplier/dlr",
          },
        },
        credentials: {
          create: {
            authMethod: data.authType,
            username: data.username?.trim() || null,
            encryptedPassword: encryptedPassData?.encrypted || null,
            encryptedApiKey: encryptedKeyData?.encrypted || null,
            iv: encryptedPassData?.iv || encryptedKeyData?.iv || null,
            authTag: encryptedPassData?.authTag || encryptedKeyData?.authTag || null,
            isActive: true,
          },
        },
        routes: {
          create: {
            routeName: `${data.name} Default Route`,
            routeCode: `RT-${code}`,
            prefix: "*",
            priority: 1,
            weight: 100,
            costPerSms: data.costPerSms || 0.01,
            status: "Active",
          },
        },
      },
      include: {
        balance: true,
        credentials: true,
        endpoints: true,
        connections: true,
        routes: true,
        dlrConfiguration: true,
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "CREATE_SUPPLIER",
          details: `Created upstream carrier supplier ${created.name} (${created.code})`,
        },
      });
    }

    return serializeSupplier(created);
  },

  /**
   * Update supplier details, settings, and credentials
   */
  async update(id: string, data: UpdateSupplierInput, userId?: string) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: { credentials: true, balance: true },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    // Update credentials if password or apiKey provided
    if (data.password || data.apiKey || data.username) {
      const existingCred = supplier.credentials[0];
      let encryptedPassData = null;
      let encryptedKeyData = null;

      if (data.password) {
        encryptedPassData = encryptCredential(data.password);
      }
      if (data.apiKey) {
        encryptedKeyData = encryptCredential(data.apiKey);
      }

      if (existingCred) {
        await prisma.supplierCredentials.update({
          where: { id: existingCred.id },
          data: {
            username: data.username !== undefined ? data.username : existingCred.username,
            encryptedPassword:
              encryptedPassData?.encrypted !== undefined
                ? encryptedPassData.encrypted
                : existingCred.encryptedPassword,
            encryptedApiKey:
              encryptedKeyData?.encrypted !== undefined
                ? encryptedKeyData.encrypted
                : existingCred.encryptedApiKey,
            iv: encryptedPassData?.iv || encryptedKeyData?.iv || existingCred.iv,
            authTag: encryptedPassData?.authTag || encryptedKeyData?.authTag || existingCred.authTag,
            authMethod: data.authType || existingCred.authMethod,
          },
        });
      } else {
        await prisma.supplierCredentials.create({
          data: {
            supplierId: supplier.id,
            authMethod: data.authType || "API_KEY",
            username: data.username || null,
            encryptedPassword: encryptedPassData?.encrypted || null,
            encryptedApiKey: encryptedKeyData?.encrypted || null,
            iv: encryptedPassData?.iv || encryptedKeyData?.iv || null,
            authTag: encryptedPassData?.authTag || encryptedKeyData?.authTag || null,
          },
        });
      }
    }

    // Update balance if provided
    if (data.balance !== undefined && supplier.balance) {
      await prisma.supplierBalance.update({
        where: { id: supplier.balance.id },
        data: { balance: data.balance },
      });
    }

    // Update cost per SMS route if provided
    if (data.costPerSms !== undefined) {
      const existingRoute = await prisma.supplierRoute.findFirst({
        where: { supplierId: supplier.id },
      });
      if (existingRoute) {
        await prisma.supplierRoute.update({
          where: { id: existingRoute.id },
          data: { costPerSms: data.costPerSms },
        });
      } else {
        await prisma.supplierRoute.create({
          data: {
            supplierId: supplier.id,
            routeName: `${supplier.name} Default Route`,
            routeCode: `RT-${supplier.code}`,
            prefix: "*",
            priority: 1,
            weight: 100,
            costPerSms: data.costPerSms,
            status: "Active",
          },
        });
      }
    }

    const updated = await prisma.supplier.update({
      where: { id: supplier.id },
      data: {
        name: data.name !== undefined ? data.name.trim() : undefined,
        companyName: data.companyName !== undefined ? data.companyName?.trim() || null : undefined,
        country: data.country !== undefined ? data.country.trim() : undefined,
        protocol: data.protocol !== undefined ? data.protocol : undefined,
        dailyMessageLimitMin:
          data.dailyMessageLimitMin !== undefined ? data.dailyMessageLimitMin : undefined,
        dailyMessageLimit:
          data.dailyMessageLimit !== undefined ? data.dailyMessageLimit : undefined,
        apiBaseUrl: data.apiBaseUrl !== undefined ? data.apiBaseUrl?.trim() || null : undefined,
        authMethod: data.authType !== undefined ? data.authType : undefined,
        status: data.status !== undefined ? data.status : undefined,
        defaultCurrency: data.currency !== undefined ? data.currency : undefined,
        tpsLimit: data.tpsLimit !== undefined ? data.tpsLimit : undefined,
        timeoutMs: data.timeoutMs !== undefined ? data.timeoutMs : undefined,
        retryCount: data.retryCount !== undefined ? data.retryCount : undefined,
        dlrSupported: data.dlrSupported !== undefined ? data.dlrSupported : undefined,
        balanceMonitoring:
          data.balanceMonitoring !== undefined ? data.balanceMonitoring : undefined,
        defaultSenderId:
          data.defaultSenderId !== undefined ? data.defaultSenderId : undefined,
        notes: data.notes !== undefined ? data.notes?.trim() || null : undefined,
        metadata: data.metadata !== undefined ? data.metadata : undefined,
        updatedById: userId,
      },
      include: {
        balance: true,
        credentials: { where: { isActive: true } },
        endpoints: true,
        connections: true,
        routes: true,
        dlrConfiguration: true,
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "UPDATE_SUPPLIER",
          details: `Updated supplier ${updated.name} (${updated.code})`,
        },
      });
    }

    return serializeSupplier(updated);
  },

  /**
   * Toggle supplier status (ACTIVE, INACTIVE, SUSPENDED, MAINTENANCE)
   */
  async toggleStatus(id: string, status: any, userId?: string) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    const updated = await prisma.supplier.update({
      where: { id: supplier.id },
      data: { status, updatedById: userId },
      include: {
        balance: true,
        credentials: { where: { isActive: true } },
        endpoints: true,
        connections: true,
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "TOGGLE_SUPPLIER_STATUS",
          details: `Changed supplier ${supplier.name} status to ${status}`,
        },
      });
    }

    return serializeSupplier(updated);
  },

  /**
   * Safe deletion of supplier
   */
  async delete(id: string, userId?: string) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    await prisma.supplier.delete({ where: { id: supplier.id } });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "DELETE_SUPPLIER",
          details: `Deleted supplier ${supplier.name} (${supplier.code})`,
        },
      });
    }

    return { deleted: true, id: supplier.id, code: supplier.code, name: supplier.name };
  },

  /**
   * Test live heartbeat/connection to upstream supplier using dedicated adapter
   */
  async testConnection(id: string, userId?: string) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: { credentials: { where: { isActive: true } }, connections: true },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    const cred = supplier.credentials[0];
    let password = "";
    let apiKey = "";

    if (cred?.encryptedPassword && cred.iv && cred.authTag) {
      try {
        password = decryptCredential(cred.encryptedPassword, cred.iv, cred.authTag);
      } catch {
        // failed decrypt
      }
    }

    if (cred?.encryptedApiKey && cred.iv && cred.authTag) {
      try {
        apiKey = decryptCredential(cred.encryptedApiKey, cred.iv, cred.authTag);
      } catch {
        // failed decrypt
      }
    }

    const baseUrl = supplier.apiBaseUrl || "http://localhost:20003";
    let result: ConnectionTestResult;
    if (supplier.protocol === "SMPP") {
      const conn = supplier.connections[0];
      const parsed = parseHostPort(supplier.apiBaseUrl, conn?.port || 2775);
      const host = conn?.host && conn.host !== "localhost" ? conn.host : parsed.host;
      const port = conn?.port || parsed.port;
      result = await testSmppConnection(
        host,
        port,
        cred?.username || "",
        password,
        supplier.timeoutMs || 6000
      );
    } else {
      const adapter = getSupplierAdapter(supplier.code, supplier.metadata);

      // Perform live connection test against actual documented API
      result = await adapter.testConnection(baseUrl, {
        username: cred?.username || "",
        password,
        apiKey,
      });
    }

    // Update supplier connection status and latency
    await prisma.supplier.update({
      where: { id: supplier.id },
      data: {
        connectionStatus: result.status,
        latencyMs: result.latencyMs,
      },
    });

    // Update connection record
    if (supplier.connections[0]) {
      await prisma.supplierConnection.update({
        where: { id: supplier.connections[0].id },
        data: {
          status: result.status,
          latencyMs: result.latencyMs,
          lastPingAt: new Date(),
        },
      });
    }

    // Record health log
    await prisma.supplierHealthLog.create({
      data: {
        supplierId: supplier.id,
        status: result.status,
        latencyMs: result.latencyMs,
        httpStatus: result.statusCode,
        errorMessage: result.success ? null : result.message,
      },
    });

    // Record request/response logs
    const reqLog = await prisma.supplierRequestLog.create({
      data: {
        supplierId: supplier.id,
        endpoint: `${baseUrl}/test-connection`,
        method: "GET",
        action: "TEST_CONNECTION",
        requestPayload: { account: cred?.username || "anonymous" },
      },
    });

    await prisma.supplierResponseLog.create({
      data: {
        supplierId: supplier.id,
        requestLogId: reqLog.id,
        statusCode: result.statusCode,
        latencyMs: result.latencyMs,
        isSuccess: result.success,
        errorMessage: result.success ? null : result.message,
        responsePayload: result.details || {},
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "TEST_SUPPLIER_CONNECTION",
          details: `Heartbeat ping to ${supplier.name}: ${result.status} (${result.latencyMs}ms)`,
        },
      });
    }

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      ...result,
    };
  },

  /**
   * Fetch balance from upstream supplier using adapter and sync with database
   */
  async getBalance(id: string) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: { credentials: { where: { isActive: true } }, balance: true },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    const cred = supplier.credentials[0];
    let password = "";
    let apiKey = "";

    if (cred?.encryptedPassword && cred.iv && cred.authTag) {
      try {
        password = decryptCredential(cred.encryptedPassword, cred.iv, cred.authTag);
      } catch {
        // ignore
      }
    }
    if (cred?.encryptedApiKey && cred.iv && cred.authTag) {
      try {
        apiKey = decryptCredential(cred.encryptedApiKey, cred.iv, cred.authTag);
      } catch {
        // ignore
      }
    }

    const adapter = getSupplierAdapter(supplier.code, supplier.metadata);
    const balanceResult = await adapter.getBalance(supplier.apiBaseUrl || "http://localhost:20003", {
      username: cred?.username || "",
      password,
      apiKey,
    });

    if (balanceResult.success && supplier.balance) {
      await prisma.supplierBalance.update({
        where: { id: supplier.balance.id },
        data: {
          balance: balanceResult.balance,
          giftBalance: balanceResult.giftBalance || 0,
          lastCheckedAt: new Date(),
          lastSyncStatus: "SUCCESS",
        },
      });
    }

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      balance: balanceResult.success
        ? balanceResult.balance
        : supplier.balance
        ? Number(supplier.balance.balance)
        : 0,
      giftBalance: balanceResult.giftBalance || 0,
      currency: supplier.defaultCurrency,
      isLiveSynced: balanceResult.success,
      error: balanceResult.error || null,
    };
  },

  /**
   * Get logs (request/response logs and health logs) for a supplier
   */
  async getLogs(id: string, limit = 20) {
    const supplier = await prisma.supplier.findFirst({
      where: { OR: [{ id }, { code: id }] },
    });

    if (!supplier) {
      throw ApiError.notFound("Supplier not found");
    }

    const [requestLogs, healthLogs] = await Promise.all([
      prisma.supplierRequestLog.findMany({
        where: { supplierId: supplier.id },
        take: limit,
        orderBy: { createdAt: "desc" },
        include: { responses: true },
      }),
      prisma.supplierHealthLog.findMany({
        where: { supplierId: supplier.id },
        take: limit,
        orderBy: { checkedAt: "desc" },
      }),
    ]);

    return {
      supplierId: supplier.id,
      requestLogs,
      healthLogs,
    };
  },

  /**
   * List all configured supplier buy rates / route costs across all upstream carriers
   */
  async listAllRates(rawQuery: Record<string, any> = {}) {
    const { page, limit, skip, search, sortBy, sortOrder } = parseListQuery(rawQuery, {
      allowedSortFields: ["updatedAt", "country", "prefix", "costPerSms", "supplierName"],
      defaultSortBy: "updatedAt",
      defaultSortOrder: "desc",
    });

    const supplierFilter: any = {};
    if (rawQuery.supplierId && rawQuery.supplierId !== "ALL") {
      supplierFilter.supplierId = String(rawQuery.supplierId);
    }

    const [supplierRates, supplierRoutes] = await Promise.all([
      prisma.supplierRate.findMany({
        where: supplierFilter,
        include: {
          supplier: {
            select: {
              id: true,
              code: true,
              name: true,
              country: true,
              defaultCurrency: true,
              protocol: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.supplierRoute.findMany({
        where: supplierFilter,
        include: {
          supplier: {
            select: {
              id: true,
              code: true,
              name: true,
              country: true,
              defaultCurrency: true,
              protocol: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
    ]);

    const items: any[] = [];

    for (const r of supplierRates) {
      items.push({
        id: r.id,
        supplierId: r.supplierId,
        supplierName: r.supplier.name,
        supplierCode: r.supplier.code,
        country: r.country,
        operator: r.operator || "All Networks",
        prefix: r.prefix,
        costPerSms: Number(r.rate),
        currency: r.currency || r.supplier.defaultCurrency || "USD",
        trafficType: "Wholesale Direct",
        effectiveFrom: r.effectiveFrom,
        updatedAt: r.updatedAt,
      });
    }

    for (const rt of supplierRoutes) {
      const alreadyAdded = items.some(
        (i) => i.supplierId === rt.supplierId && i.prefix === rt.prefix
      );
      if (!alreadyAdded) {
        items.push({
          id: rt.id,
          supplierId: rt.supplierId,
          supplierName: rt.supplier.name,
          supplierCode: rt.supplier.code,
          country: rt.supplier.country,
          operator: rt.routeName || "Standard Route",
          prefix: rt.prefix,
          costPerSms: Number(rt.costPerSms),
          currency: rt.supplier.defaultCurrency || "USD",
          trafficType: "Direct Transit",
          effectiveFrom: rt.createdAt,
          updatedAt: rt.updatedAt,
        });
      }
    }

    let filtered = items;
    if (rawQuery.country && rawQuery.country !== "ALL") {
      const c = String(rawQuery.country).toLowerCase();
      filtered = filtered.filter((i) => i.country.toLowerCase().includes(c));
    }
    if (rawQuery.currency && rawQuery.currency !== "ALL") {
      const cur = String(rawQuery.currency).toUpperCase();
      filtered = filtered.filter((i) => i.currency.toUpperCase() === cur);
    }
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (i) =>
          i.supplierName.toLowerCase().includes(q) ||
          i.supplierCode.toLowerCase().includes(q) ||
          i.country.toLowerCase().includes(q) ||
          i.operator.toLowerCase().includes(q) ||
          i.prefix.toLowerCase().includes(q)
      );
    }

    filtered.sort((a, b) => {
      const av = a[sortBy];
      const bv = b[sortBy];
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : new Date(av || 0).getTime() && sortBy === "updatedAt"
          ? new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
          : String(av || "").localeCompare(String(bv || ""));
      return sortOrder === "asc" ? cmp : -cmp;
    });

    const total = filtered.length;
    const paged = filtered.slice(skip, skip + limit);

    return {
      items: paged,
      pagination: buildPaginationMeta(page, limit, total),
    };
  },
};

/**
 * Group today's (UTC) successful SupplierAttempt counts for the given supplier IDs.
 */
export async function getTodaySupplierAttemptCounts(
  supplierIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!supplierIds || supplierIds.length === 0) return counts;

  const startOfTodayUtc = new Date();
  startOfTodayUtc.setUTCHours(0, 0, 0, 0);

  const grouped = await prisma.supplierAttempt.groupBy({
    by: ["supplierId"],
    where: {
      supplierId: { in: supplierIds },
      status: "SUCCESS",
      createdAt: { gte: startOfTodayUtc },
    },
    _count: { id: true },
  });

  for (const row of grouped) {
    counts.set(row.supplierId, row._count.id);
  }
  return counts;
}

/**
 * Resolve the effective daily cap for a supplier:
 * - null/0 maxLimit => null (unlimited)
 * - null/0 minLimit or minLimit >= maxLimit => maxLimit (exact cap)
 * - otherwise deterministically hashes (supplierId + YYYY-MM-DD) into [minLimit, maxLimit].
 */
export function resolveDailySupplierCap(
  supplierId: string,
  minLimit?: number | null,
  maxLimit?: number | null
): number | null {
  if (!maxLimit || maxLimit <= 0) return null;
  if (!minLimit || minLimit <= 0 || minLimit >= maxLimit) return maxLimit;

  const utcDate = new Date().toISOString().slice(0, 10);
  const hashHex = crypto
    .createHash("sha256")
    .update(`${supplierId}:${utcDate}`)
    .digest("hex")
    .slice(0, 8);
  const hashInt = parseInt(hashHex, 16);
  const span = maxLimit - minLimit + 1;
  return minLimit + (hashInt % span);
}
