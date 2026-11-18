import crypto from "crypto";
import bcrypt from "bcrypt";
import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { ipWhitelistService } from "../ip-whitelist/ip-whitelist.service.js";
import { CreateSmppAccountInput, UpdateSmppAccountInput } from "./smpp.schema.js";

// Cryptographically secure SMPP password generator (SMPP 3.4 max length compatible)
function generateSecureSmppPassword(length = 10): string {
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  let password = "";
  const randomBytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    const byte = randomBytes[i] ?? 0;
    password += charset[byte % charset.length];
  }
  return password;
}

// Generate unique System ID (&le; 16 characters for SMPP 3.4 compatibility)
function generateUniqueSystemId(baseName: string): string {
  const clean = baseName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  const suffix = crypto.randomBytes(3).toString("hex").slice(0, 5);
  return `${clean}_${suffix}`.slice(0, 16);
}

// Generate unique Account Code
function generateAccountCode(customerCode: string, count: number): string {
  const seq = String(count + 1).padStart(2, "0");
  return `SMPP-${customerCode}-${seq}`;
}

export const smppService = {
  /**
   * Provision a new Customer SMPP Account
   */
  async createAccount(data: CreateSmppAccountInput, userId?: string) {
    const customer = await prisma.customer.findUnique({
      where: { id: data.customerId },
      include: { _count: { select: { smppAccounts: true } } },
    });

    if (!customer) {
      throw ApiError.notFound("Selected customer not found in database");
    }

    // 1. Determine System ID
    let systemId = data.systemId?.trim().toLowerCase();
    if (!systemId) {
      systemId = generateUniqueSystemId(customer.customerCode || customer.displayName);
    }

    // Ensure System ID uniqueness (SMPP logins must be globally unique)
    const existing = await prisma.customerSmppAccount.findFirst({
      where: { systemId, deletedAt: null },
    });
    if (existing) {
      throw ApiError.conflict(`SMPP System ID '${systemId}' is already in use by another account.`);
    }

    // 2. Generate or validate password
    const rawPassword = data.password?.trim() || generateSecureSmppPassword(10);
    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const passwordPrefix = rawPassword.slice(0, 3) + "...";

    // 3. Generate internal account code
    const accountCode = generateAccountCode(customer.customerCode, customer._count.smppAccounts);

    // 4. Resolve Bind Permissions
    let bindTransmitterEnabled = data.bindTransmitterEnabled ?? true;
    let bindReceiverEnabled = data.bindReceiverEnabled ?? true;
    let bindTransceiverEnabled = data.bindTransceiverEnabled ?? true;

    if (data.bindType === "Transceiver") {
      bindTransceiverEnabled = true;
      bindTransmitterEnabled = false;
      bindReceiverEnabled = false;
    } else if (data.bindType === "Transmitter") {
      bindTransmitterEnabled = true;
      bindTransceiverEnabled = false;
      bindReceiverEnabled = false;
    } else if (data.bindType === "Receiver") {
      bindReceiverEnabled = true;
      bindTransceiverEnabled = false;
      bindTransmitterEnabled = false;
    }

    // 5. Create account in database
    const smppAccount = await prisma.customerSmppAccount.create({
      data: {
        customerId: customer.id,
        accountName: data.accountName.trim(),
        accountCode,
        systemId,
        passwordHash,
        passwordPrefix,
        bindTransmitterEnabled,
        bindReceiverEnabled,
        bindTransceiverEnabled,
        smppVersion: data.smppVersion || "3.4",
        systemType: data.systemType?.trim() || null,
        addressTon: data.addressTon ?? 0,
        addressNpi: data.addressNpi ?? 0,
        addressRange: data.addressRange?.trim() || null,
        maxSessions: data.maxSessions ?? 1,
        tpsLimit: data.tpsLimit ?? 50,
        dailyMessageLimit: data.dailyMessageLimit ? BigInt(data.dailyMessageLimit) : null,
        accountStatus: data.accountStatus || "ACTIVE",
        ipWhitelistEnabled: data.ipWhitelistEnabled ?? false,
        moEnabled: data.moEnabled ?? false,
        mtEnabled: data.mtEnabled ?? true,
        dlrEnabled: data.dlrEnabled ?? true,
        notes: data.notes?.trim() || null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      },
    });

    // 6. Handle Allowed IPs
    if (data.allowedIps) {
      const ips = Array.isArray(data.allowedIps)
        ? data.allowedIps
        : data.allowedIps.split(",").map((s) => s.trim()).filter(Boolean);

      for (const ip of ips) {
        if (ip) {
          await prisma.customerSmppAllowedIp.create({
            data: {
              smppAccountId: smppAccount.id,
              ipAddress: ip,
            },
          }).catch(() => {});
        }
      }
    }

    // 7. Handle Allowed Sender IDs
    if (data.allowedSenderIds) {
      const senders = Array.isArray(data.allowedSenderIds)
        ? data.allowedSenderIds
        : data.allowedSenderIds.split(",").map((s) => s.trim()).filter(Boolean);

      for (const s of senders) {
        if (s) {
          await prisma.customerSmppSenderId.create({
            data: {
              smppAccountId: smppAccount.id,
              senderId: s,
              status: "APPROVED",
            },
          }).catch(() => {});
        }
      }
    }

    // 8. Handle Allowed Destinations
    if (data.allowedDestinations) {
      const dests = Array.isArray(data.allowedDestinations)
        ? data.allowedDestinations
        : data.allowedDestinations.split(",").map((s) => s.trim()).filter(Boolean);

      for (const d of dests) {
        if (d) {
          await prisma.customerSmppDestinationPermission.create({
            data: {
              smppAccountId: smppAccount.id,
              countryCode: d,
              enabled: true,
            },
          }).catch(() => {});
        }
      }
    }

    // 9. Audit Logging
    await prisma.customerSmppAuditLog.create({
      data: {
        smppAccountId: smppAccount.id,
        performedBy: userId || "SYSTEM",
        action: "SMPP_ACCOUNT_CREATED",
        newValues: {
          accountCode,
          systemId,
          maxSessions: smppAccount.maxSessions,
          tpsLimit: smppAccount.tpsLimit,
          accountStatus: smppAccount.accountStatus,
        },
      },
    });

    await prisma.customerAuditLog.create({
      data: {
        customerId: customer.id,
        action: "PROVISION_SMPP_ACCOUNT",
        performedBy: userId || "SYSTEM",
        details: `Provisioned SMPP Account '${smppAccount.accountName}' (System ID: ${systemId})`,
      },
    });

    // 10. Return account with one-time plaintext password
    return {
      account: {
        id: smppAccount.id,
        customerId: smppAccount.customerId,
        customerName: customer.displayName,
        customerCode: customer.customerCode,
        accountName: smppAccount.accountName,
        accountCode: smppAccount.accountCode,
        systemId: smppAccount.systemId,
        passwordPrefix: smppAccount.passwordPrefix,
        bindTransmitterEnabled: smppAccount.bindTransmitterEnabled,
        bindReceiverEnabled: smppAccount.bindReceiverEnabled,
        bindTransceiverEnabled: smppAccount.bindTransceiverEnabled,
        smppVersion: smppAccount.smppVersion,
        systemType: smppAccount.systemType,
        addressTon: smppAccount.addressTon,
        addressNpi: smppAccount.addressNpi,
        addressRange: smppAccount.addressRange,
        maxSessions: smppAccount.maxSessions,
        tpsLimit: smppAccount.tpsLimit,
        accountStatus: smppAccount.accountStatus,
        ipWhitelistEnabled: smppAccount.ipWhitelistEnabled,
        moEnabled: smppAccount.moEnabled,
        mtEnabled: smppAccount.mtEnabled,
        dlrEnabled: smppAccount.dlrEnabled,
        host: "smpp.revoxtelecom.com",
        port: 2775,
        activeSessions: 0,
        createdAt: smppAccount.createdAt,
      },
      // IMPORTANT: Plaintext password is returned ONLY ONCE upon creation
      generatedPassword: rawPassword,
    };
  },

  /**
   * List SMPP accounts (search, filter, pagination, stats)
   */
  async listAccounts(query: {
    page?: number | string;
    limit?: number | string;
    search?: string;
    status?: string;
    customerId?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const skip = (page - 1) * limit;

    const where: any = {
      deletedAt: null,
    };

    if (query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.status && query.status !== "ALL") {
      where.accountStatus = query.status;
    }

    if (query.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { systemId: { contains: s, mode: "insensitive" } },
        { accountName: { contains: s, mode: "insensitive" } },
        { accountCode: { contains: s, mode: "insensitive" } },
        { customer: { displayName: { contains: s, mode: "insensitive" } } },
        { customer: { customerCode: { contains: s, mode: "insensitive" } } },
        { allowedIps: { some: { ipAddress: { contains: s } } } },
      ];
    }

    const [items, total, statsGroup] = await Promise.all([
      prisma.customerSmppAccount.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          customer: {
            select: {
              id: true,
              customerCode: true,
              displayName: true,
              companyName: true,
              accountStatus: true,
            },
          },
          allowedIps: {
            select: { id: true, ipAddress: true, description: true },
          },
          senderIds: {
            select: { id: true, senderId: true, status: true },
          },
          destinationPermissions: {
            select: { id: true, countryCode: true, enabled: true },
          },
          sessions: {
            where: { sessionStatus: "BOUND" },
            select: { id: true },
          },
        },
      }),
      prisma.customerSmppAccount.count({ where }),
      prisma.customerSmppAccount.groupBy({
        by: ["accountStatus"],
        where: { deletedAt: null },
        _count: { id: true },
        _sum: { tpsLimit: true, maxSessions: true },
      }),
    ]);

    let activeAccounts = 0;
    let suspendedAccounts = 0;
    let pendingAccounts = 0;
    let inactiveAccounts = 0;
    let totalTpsAllocated = 0;
    let maxSessionsAllocated = 0;
    let totalAccounts = 0;

    for (const g of statsGroup) {
      const count = g._count.id;
      totalAccounts += count;
      totalTpsAllocated += g._sum.tpsLimit || 0;
      maxSessionsAllocated += g._sum.maxSessions || 0;

      if (g.accountStatus === "ACTIVE") activeAccounts += count;
      else if (g.accountStatus === "SUSPENDED") suspendedAccounts += count;
      else if (g.accountStatus === "PENDING") pendingAccounts += count;
      else if (g.accountStatus === "INACTIVE") inactiveAccounts += count;
    }

    const formattedItems = items.map((a) => {
      // Determine bind label
      let bindLabel = "Transceiver";
      if (a.bindTransceiverEnabled && !a.bindTransmitterEnabled && !a.bindReceiverEnabled) {
        bindLabel = "Transceiver (TRX)";
      } else if (a.bindTransmitterEnabled && !a.bindReceiverEnabled && !a.bindTransceiverEnabled) {
        bindLabel = "Transmitter (TX)";
      } else if (a.bindReceiverEnabled && !a.bindTransmitterEnabled && !a.bindTransceiverEnabled) {
        bindLabel = "Receiver (RX)";
      } else if (a.bindTransceiverEnabled && a.bindTransmitterEnabled) {
        bindLabel = "Multi-Bind (TRX/TX)";
      }

      return {
        id: a.id,
        customerId: a.customerId,
        customerName: a.customer.displayName,
        customerCode: a.customer.customerCode,
        companyName: a.customer.companyName,
        accountName: a.accountName,
        accountCode: a.accountCode,
        systemId: a.systemId,
        passwordPrefix: a.passwordPrefix || "••••",
        host: "smpp.revoxtelecom.com",
        port: 2775,
        bindType: bindLabel,
        bindTransmitterEnabled: a.bindTransmitterEnabled,
        bindReceiverEnabled: a.bindReceiverEnabled,
        bindTransceiverEnabled: a.bindTransceiverEnabled,
        smppVersion: a.smppVersion,
        systemType: a.systemType || "SMS",
        addressTon: a.addressTon,
        addressNpi: a.addressNpi,
        addressRange: a.addressRange,
        maxSessions: a.maxSessions,
        activeSessions: a.sessions.length, // Currently 0 since listener is in standby
        tpsLimit: a.tpsLimit,
        dailyMessageLimit: a.dailyMessageLimit ? Number(a.dailyMessageLimit) : null,
        accountStatus: a.accountStatus,
        ipWhitelistEnabled: a.ipWhitelistEnabled,
        allowedIps: a.allowedIps.map((ip) => ip.ipAddress),
        allowedSenderIds: a.senderIds.map((s) => s.senderId),
        allowedDestinations: a.destinationPermissions.map((d) => d.countryCode),
        moEnabled: a.moEnabled,
        mtEnabled: a.mtEnabled,
        dlrEnabled: a.dlrEnabled,
        lastConnected: a.lastConnectedAt ? a.lastConnectedAt.toISOString() : "Never",
        expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null,
        notes: a.notes,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
      };
    });

    return {
      items: formattedItems,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      stats: {
        totalAccounts,
        activeAccounts,
        suspendedAccounts,
        pendingAccounts,
        inactiveAccounts,
        totalTpsAllocated,
        maxSessionsAllocated,
        serverListenerStatus: "STANDBY",
      },
    };
  },

  /**
   * Get single SMPP account by ID
   */
  async getAccountById(id: string) {
    const a = await prisma.customerSmppAccount.findFirst({
      where: { id, deletedAt: null },
      include: {
        customer: true,
        allowedIps: true,
        senderIds: true,
        destinationPermissions: true,
        sessions: {
          orderBy: { connectedAt: "desc" },
          take: 20,
        },
        auditLogs: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        usage: {
          orderBy: { usageDate: "desc" },
          take: 30,
        },
      },
    });

    if (!a) {
      throw ApiError.notFound("Customer SMPP account not found");
    }

    return {
      id: a.id,
      customerId: a.customerId,
      customer: {
        id: a.customer.id,
        customerCode: a.customer.customerCode,
        displayName: a.customer.displayName,
        companyName: a.customer.companyName,
        accountStatus: a.customer.accountStatus,
      },
      accountName: a.accountName,
      accountCode: a.accountCode,
      systemId: a.systemId,
      passwordPrefix: a.passwordPrefix,
      host: "smpp.revoxtelecom.com",
      port: 2775,
      bindTransmitterEnabled: a.bindTransmitterEnabled,
      bindReceiverEnabled: a.bindReceiverEnabled,
      bindTransceiverEnabled: a.bindTransceiverEnabled,
      smppVersion: a.smppVersion,
      systemType: a.systemType,
      addressTon: a.addressTon,
      addressNpi: a.addressNpi,
      addressRange: a.addressRange,
      maxSessions: a.maxSessions,
      tpsLimit: a.tpsLimit,
      dailyMessageLimit: a.dailyMessageLimit ? Number(a.dailyMessageLimit) : null,
      accountStatus: a.accountStatus,
      ipWhitelistEnabled: a.ipWhitelistEnabled,
      allowedIps: a.allowedIps,
      senderIds: a.senderIds,
      destinationPermissions: a.destinationPermissions,
      sessions: a.sessions,
      auditLogs: a.auditLogs,
      usage: a.usage,
      moEnabled: a.moEnabled,
      mtEnabled: a.mtEnabled,
      dlrEnabled: a.dlrEnabled,
      lastConnectedAt: a.lastConnectedAt,
      expiresAt: a.expiresAt,
      notes: a.notes,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  },

  /**
   * Update SMPP account configuration
   */
  async updateAccount(id: string, data: UpdateSmppAccountInput, userId?: string) {
    const account = await prisma.customerSmppAccount.findFirst({
      where: { id, deletedAt: null },
    });
    if (!account) throw ApiError.notFound("Customer SMPP account not found");

    const previousValues = {
      accountName: account.accountName,
      maxSessions: account.maxSessions,
      tpsLimit: account.tpsLimit,
      accountStatus: account.accountStatus,
      ipWhitelistEnabled: account.ipWhitelistEnabled,
    };

    const updated = await prisma.customerSmppAccount.update({
      where: { id: account.id },
      data: {
        accountName: data.accountName?.trim() || undefined,
        bindTransmitterEnabled: data.bindTransmitterEnabled,
        bindReceiverEnabled: data.bindReceiverEnabled,
        bindTransceiverEnabled: data.bindTransceiverEnabled,
        systemType: data.systemType !== undefined ? data.systemType?.trim() : undefined,
        addressTon: data.addressTon,
        addressNpi: data.addressNpi,
        addressRange: data.addressRange !== undefined ? data.addressRange?.trim() : undefined,
        maxSessions: data.maxSessions,
        tpsLimit: data.tpsLimit,
        dailyMessageLimit: data.dailyMessageLimit !== undefined ? (data.dailyMessageLimit ? BigInt(data.dailyMessageLimit) : null) : undefined,
        accountStatus: data.accountStatus,
        ipWhitelistEnabled: data.ipWhitelistEnabled,
        moEnabled: data.moEnabled,
        mtEnabled: data.mtEnabled,
        dlrEnabled: data.dlrEnabled,
        notes: data.notes !== undefined ? data.notes?.trim() : undefined,
        expiresAt: data.expiresAt !== undefined ? (data.expiresAt ? new Date(data.expiresAt) : null) : undefined,
      },
    });

    // Update Allowed IPs if provided
    if (data.allowedIps !== undefined) {
      await prisma.customerSmppAllowedIp.deleteMany({ where: { smppAccountId: id } });
      const ips = Array.isArray(data.allowedIps)
        ? data.allowedIps
        : (data.allowedIps || "").split(",").map((s) => s.trim()).filter(Boolean);
      for (const ip of ips) {
        await prisma.customerSmppAllowedIp.create({
          data: { smppAccountId: id, ipAddress: ip },
        }).catch(() => {});
      }
    }

    // Audit Log
    await prisma.customerSmppAuditLog.create({
      data: {
        smppAccountId: id,
        performedBy: userId || "SYSTEM",
        action: "SMPP_ACCOUNT_UPDATED",
        previousValues,
        newValues: data as any,
      },
    });

    return this.getAccountById(id);
  },

  /**
   * Toggle SMPP Account Status (ACTIVE, INACTIVE, SUSPENDED, PENDING)
   */
  async toggleStatus(id: string, status: "PENDING" | "ACTIVE" | "INACTIVE" | "SUSPENDED", userId?: string) {
    const account = await prisma.customerSmppAccount.findFirst({
      where: { id, deletedAt: null },
    });
    if (!account) throw ApiError.notFound("Customer SMPP account not found");

    const previousStatus = account.accountStatus;

    const updated = await prisma.customerSmppAccount.update({
      where: { id },
      data: { accountStatus: status },
    });

    await prisma.customerSmppAuditLog.create({
      data: {
        smppAccountId: id,
        performedBy: userId || "SYSTEM",
        action: "STATUS_CHANGE",
        previousValues: { status: previousStatus },
        newValues: { status },
      },
    });

    return updated;
  },

  /**
   * Rotate SMPP Password (Secret returned ONLY ONCE)
   */
  async rotatePassword(id: string, userId?: string) {
    const account = await prisma.customerSmppAccount.findFirst({
      where: { id, deletedAt: null },
      include: { customer: true },
    });
    if (!account) throw ApiError.notFound("Customer SMPP account not found");

    const newRawPassword = generateSecureSmppPassword(10);
    const passwordHash = await bcrypt.hash(newRawPassword, 12);
    const passwordPrefix = newRawPassword.slice(0, 3) + "...";

    await prisma.customerSmppAccount.update({
      where: { id },
      data: {
        passwordHash,
        passwordPrefix,
      },
    });

    await prisma.customerSmppAuditLog.create({
      data: {
        smppAccountId: id,
        performedBy: userId || "SYSTEM",
        action: "PASSWORD_ROTATED",
        newValues: {
          systemId: account.systemId,
          rotatedAt: new Date().toISOString(),
        },
      },
    });

    return {
      success: true,
      id: account.id,
      systemId: account.systemId,
      customerName: account.customer.displayName,
      generatedPassword: newRawPassword,
    };
  },

  /**
   * Soft-delete SMPP account
   */
  async softDeleteAccount(id: string, userId?: string) {
    const account = await prisma.customerSmppAccount.findFirst({
      where: { id, deletedAt: null },
    });
    if (!account) throw ApiError.notFound("Customer SMPP account not found");

    await prisma.customerSmppAccount.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        accountStatus: "INACTIVE",
      },
    });

    await prisma.customerSmppAuditLog.create({
      data: {
        smppAccountId: id,
        performedBy: userId || "SYSTEM",
        action: "SMPP_ACCOUNT_DELETED",
      },
    });

    return { success: true, id };
  },

  /**
   * Add Allowed IP to SMPP Account
   */
  async addAllowedIp(accountId: string, data: { ipAddress: string; description?: string }, userId?: string) {
    const account = await prisma.customerSmppAccount.findFirst({
      where: { id: accountId, deletedAt: null },
    });
    if (!account) throw ApiError.notFound("SMPP account not found");

    const ip = await prisma.customerSmppAllowedIp.upsert({
      where: {
        smppAccountId_ipAddress: {
          smppAccountId: accountId,
          ipAddress: data.ipAddress.trim(),
        },
      },
      update: {
        description: data.description?.trim(),
      },
      create: {
        smppAccountId: accountId,
        ipAddress: data.ipAddress.trim(),
        description: data.description?.trim(),
      },
    });

    return ip;
  },

  /**
   * Remove Allowed IP
   */
  async removeAllowedIp(accountId: string, ipId: string, userId?: string) {
    await prisma.customerSmppAllowedIp.deleteMany({
      where: { id: ipId, smppAccountId: accountId },
    });
    return { success: true, ipId };
  },

  /**
   * Get Server Listener Status
   */
  getServerStatus() {
    return {
      running: false,
      port: 2775,
      protocol: "SMPP v3.4",
      host: "smpp.revoxtelecom.com",
      status: "STANDBY_PENDING_DEPLOYMENT",
      message:
        "RevoxTelecom SMPP TCP listener on port 2775 is in standby mode. Customer credentials and bind quotas are fully provisioned in PostgreSQL ready for verification when the SMPP daemon is started.",
      activeConnectionsCount: 0,
    };
  },

  // =========================================================================
  // RUNTIME SMPP SERVICE INTERFACE (Used by SMPP TCP daemon when deployed)
  // =========================================================================

  /**
   * Verify SMPP Bind Request (used by SMPP server on client connect)
   */
  async verifyBind(systemId: string, passwordPlain: string, remoteIp: string, bindType: "TRANSMITTER" | "RECEIVER" | "TRANSCEIVER") {
    const account = await prisma.customerSmppAccount.findFirst({
      where: {
        systemId: systemId.toLowerCase(),
        deletedAt: null,
      },
      include: {
        customer: true,
        allowedIps: true,
        sessions: {
          where: { sessionStatus: "BOUND" },
        },
      },
    });

    if (!account) {
      return {
        success: false,
        errorCode: "ESME_RINVSYSID",
        reason: "Invalid SMPP System ID",
      };
    }

    if (account.accountStatus !== "ACTIVE" || account.customer.accountStatus !== "ACTIVE") {
      return {
        success: false,
        errorCode: "ESME_RBINDFAIL",
        reason: "SMPP account or customer is inactive/suspended",
      };
    }

    if (account.expiresAt && account.expiresAt < new Date()) {
      return {
        success: false,
        errorCode: "ESME_RBINDFAIL",
        reason: "SMPP account has expired",
      };
    }

    // Customer-level Ingress Security Policy (SMPP IP Whitelisting)
    const customerIpCheck = await ipWhitelistService.verifySmppAccess({
      customerId: account.customerId,
      clientIp: remoteIp,
      systemId: account.systemId,
    });

    if (!customerIpCheck.allowed) {
      return {
        success: false,
        errorCode: "ESME_RBINDFAIL",
        reason: customerIpCheck.reason,
      };
    }

    // Account-level IP Whitelist verification (if account specifically has IP restrictions enabled)
    if (account.ipWhitelistEnabled && account.allowedIps.length > 0) {
      const allowed = account.allowedIps.some((ip) => ip.ipAddress === remoteIp || ip.ipAddress === "0.0.0.0/0");
      if (!allowed) {
        return {
          success: false,
          errorCode: "ESME_RBINDFAIL",
          reason: `Remote IP '${remoteIp}' is not whitelisted for this SMPP account`,
        };
      }
    }

    // Bind Type verification
    if (bindType === "TRANSMITTER" && !account.bindTransmitterEnabled && !account.bindTransceiverEnabled) {
      return {
        success: false,
        errorCode: "ESME_RBINDFAIL",
        reason: "Transmitter bind is not permitted for this SMPP account",
      };
    }
    if (bindType === "RECEIVER" && !account.bindReceiverEnabled && !account.bindTransceiverEnabled) {
      return {
        success: false,
        errorCode: "ESME_RBINDFAIL",
        reason: "Receiver bind is not permitted for this SMPP account",
      };
    }
    if (bindType === "TRANSCEIVER" && !account.bindTransceiverEnabled) {
      return {
        success: false,
        errorCode: "ESME_RBINDFAIL",
        reason: "Transceiver bind is not permitted for this SMPP account",
      };
    }

    // Password verification
    const passwordValid = await bcrypt.compare(passwordPlain, account.passwordHash);
    if (!passwordValid) {
      return {
        success: false,
        errorCode: "ESME_RINVPASWD",
        reason: "Invalid SMPP password",
      };
    }

    // Session quota check
    if (account.sessions.length >= account.maxSessions) {
      return {
        success: false,
        errorCode: "ESME_RALYBND",
        reason: `Maximum concurrent sessions limit reached (${account.maxSessions} sessions max)`,
      };
    }

    // Update last connected time
    await prisma.customerSmppAccount.update({
      where: { id: account.id },
      data: { lastConnectedAt: new Date() },
    });

    return {
      success: true,
      account,
      customer: account.customer,
    };
  },
};
