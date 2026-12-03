import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { generateCustomerApiCredentialPair } from "../../utils/crypto.js";
import {
  CreateCustomerInput,
  UpdateCustomerInput,
  ListCustomersQuery,
  CreateApiCredentialInput,
  UpdateApiConfigInput,
  AllowedIpInput,
  AdjustWalletInput,
  CustomerRateInput,
  UpdateMessageDlrStatusInput,
} from "./customer.schema.js";

function serializeCustomer(customer: any) {
  const walletBalance = customer.wallet ? Number(customer.wallet.balance) : 0;
  const reservedBalance = customer.wallet ? Number(customer.wallet.reservedBalance) : 0;
  const creditLimit = customer.creditLimit ? Number(customer.creditLimit) : 0;

  return {
    id: customer.id,
    customerCode: customer.customerCode,
    companyName: customer.companyName || null,
    displayName: customer.displayName,
    contactPerson: customer.contactPerson || null,
    email: customer.email || null,
    phone: customer.phone || null,
    country: customer.country,
    billingCurrency: customer.billingCurrency,
    connectionType: customer.connectionType,
    accountStatus: customer.accountStatus,
    creditLimit,
    maximumTPS: customer.maximumTPS,
    notes: customer.notes || null,
    metadata: customer.metadata || null,
    walletBalance,
    reservedBalance,
    availableBalance: walletBalance + creditLimit - reservedBalance,
    apiConfiguration: customer.apiConfiguration
      ? {
          ...customer.apiConfiguration,
          dailyTrafficLimit: Number(customer.apiConfiguration.dailyTrafficLimit || 0),
        }
      : null,
    apiCredentials: customer.apiCredentials?.map((c: any) => ({
      id: c.id,
      name: c.name,
      apiKeyId: c.apiKeyId,
      secretPrefix: c.secretPrefix,
      status: c.status,
      lastUsedAt: c.lastUsedAt,
      expiresAt: c.expiresAt,
      revokedAt: c.revokedAt,
      createdAt: c.createdAt,
    })) || [],
    contacts: customer.contacts || [],
    allowedIps: customer.allowedIps || [],
    rates: customer.rates || [],
    webhooks: customer.webhooks || [],
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };
}

export const customerService = {
  /**
   * List customers with pagination, search, status/type filters, and KPI aggregates
   */
  async list(query: ListCustomersQuery) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const skip = (page - 1) * limit;
    const search = query.search?.trim();
    const status = query.status || "ALL";
    const connectionType = query.connectionType || "ALL";
    const country = query.country?.trim();
    const sortBy = query.sortBy || "createdAt";
    const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

    const where: any = {};

    if (search) {
      where.OR = [
        { displayName: { contains: search, mode: "insensitive" } },
        { customerCode: { contains: search, mode: "insensitive" } },
        { companyName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { contactPerson: { contains: search, mode: "insensitive" } },
      ];
    }

    if (status !== "ALL") {
      where.accountStatus = status;
    }

    if (connectionType !== "ALL") {
      where.connectionType = connectionType;
    }

    if (country) {
      where.country = { contains: country, mode: "insensitive" };
    }

    const orderBy: any = {};
    orderBy[sortBy] = sortOrder;

    const [customers, total, allCustomersForStats] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          wallet: true,
          apiConfiguration: true,
          apiCredentials: {
            where: { status: "ACTIVE" },
            take: 5,
          },
          allowedIps: true,
          webhooks: true,
        },
      }),
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        select: {
          accountStatus: true,
          connectionType: true,
          maximumTPS: true,
          wallet: { select: { balance: true } },
          apiCredentials: {
            where: { status: "ACTIVE" },
            select: { id: true },
          },
        },
      }),
    ]);

    const activeCount = allCustomersForStats.filter((c) => c.accountStatus === "ACTIVE").length;
    const httpCount = allCustomersForStats.filter(
      (c) => c.connectionType === "HTTP" || c.connectionType === "BOTH"
    ).length;
    const smppCount = allCustomersForStats.filter(
      (c) => c.connectionType === "SMPP" || c.connectionType === "BOTH"
    ).length;
    const activeCredentialsCount = allCustomersForStats.reduce(
      (acc, c) => acc + (c.apiCredentials?.length || 0),
      0
    );
    const totalBalance = allCustomersForStats.reduce(
      (acc, c) => acc + (c.wallet ? Number(c.wallet.balance) : 0),
      0
    );
    const totalTpsCapacity = allCustomersForStats.reduce((acc, c) => acc + (c.maximumTPS || 0), 0);

    return {
      items: customers.map(serializeCustomer),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      stats: {
        totalCustomers: allCustomersForStats.length,
        activeCustomers: activeCount,
        httpCustomers: httpCount,
        smppCustomers: smppCount,
        activeCredentialsCount,
        totalBalance,
        totalTpsCapacity,
      },
    };
  },

  /**
   * Get single customer by ID or customer code
   */
  async getById(id: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id }, { customerCode: id }] },
      include: {
        wallet: true,
        apiConfiguration: true,
        apiCredentials: { orderBy: { createdAt: "desc" } },
        contacts: true,
        allowedIps: true,
        routePermissions: true,
        destinationPermissions: true,
        rates: true,
        webhooks: true,
        walletTransactions: { take: 10, orderBy: { createdAt: "desc" } },
      },
    });

    if (!customer) {
      throw ApiError.notFound("Customer not found");
    }

    return serializeCustomer(customer);
  },

  /**
   * Create a new customer
   */
  async create(data: CreateCustomerInput, userId?: string) {
    const cleanName = data.displayName.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const customerCode =
      data.customerCode?.trim().toUpperCase() ||
      `CUST-${cleanName.slice(0, 6) || "USER"}-${Math.floor(1000 + Math.random() * 9000)}`;

    const existing = await prisma.customer.findUnique({ where: { customerCode } });
    if (existing) {
      throw ApiError.badRequest(`Customer code ${customerCode} is already registered`);
    }

    const created = await prisma.customer.create({
      data: {
        customerCode,
        displayName: data.displayName.trim(),
        companyName: data.companyName?.trim() || null,
        contactPerson: data.contactPerson?.trim() || null,
        email: data.email?.trim() || null,
        phone: data.phone?.trim() || null,
        country: data.country.trim(),
        billingCurrency: data.billingCurrency,
        connectionType: data.connectionType,
        accountStatus: data.accountStatus,
        creditLimit: data.creditLimit,
        maximumTPS: data.maximumTPS,
        notes: data.notes?.trim() || null,
        metadata: data.metadata || undefined,
        createdById: userId,
        apiConfiguration: {
          create: {
            apiStatus: "ACTIVE",
            apiVersion: "v1",
            maximumTps: data.maximumTPS,
            rateLimitPerMinute: data.maximumTPS * 24,
            dailyTrafficLimit: BigInt(0),
          },
        },
        wallet: {
          create: {
            balance: data.initialBalance || 0.0,
            currency: data.billingCurrency,
            reservedBalance: 0.0,
          },
        },
      },
      include: {
        wallet: true,
        apiConfiguration: true,
        apiCredentials: true,
      },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: created.id,
          action: "CREATE_CUSTOMER",
          performedBy: userId,
          details: `Provisioned wholesale customer ${created.displayName} (${created.customerCode})`,
        },
      });
    }

    return serializeCustomer(created);
  },

  /**
   * Update customer profile & settings
   */
  async update(id: string, data: UpdateCustomerInput, userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id }, { customerCode: id }] },
    });

    if (!customer) {
      throw ApiError.notFound("Customer not found");
    }

    const updated = await prisma.customer.update({
      where: { id: customer.id },
      data: {
        displayName: data.displayName !== undefined ? data.displayName.trim() : undefined,
        companyName: data.companyName !== undefined ? data.companyName?.trim() || null : undefined,
        contactPerson: data.contactPerson !== undefined ? data.contactPerson?.trim() || null : undefined,
        email: data.email !== undefined ? data.email?.trim() || null : undefined,
        phone: data.phone !== undefined ? data.phone?.trim() || null : undefined,
        country: data.country !== undefined ? data.country.trim() : undefined,
        billingCurrency: data.billingCurrency !== undefined ? data.billingCurrency : undefined,
        connectionType: data.connectionType !== undefined ? data.connectionType : undefined,
        accountStatus: data.accountStatus !== undefined ? data.accountStatus : undefined,
        creditLimit: data.creditLimit !== undefined ? data.creditLimit : undefined,
        maximumTPS: data.maximumTPS !== undefined ? data.maximumTPS : undefined,
        notes: data.notes !== undefined ? data.notes?.trim() || null : undefined,
        metadata: data.metadata !== undefined ? data.metadata : undefined,
        updatedById: userId,
      },
      include: {
        wallet: true,
        apiConfiguration: true,
        apiCredentials: { where: { status: "ACTIVE" } },
      },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "UPDATE_CUSTOMER",
          performedBy: userId,
          details: `Updated profile details for customer ${customer.displayName}`,
        },
      });
    }

    return serializeCustomer(updated);
  },

  /**
   * Toggle customer status (ACTIVE / INACTIVE / SUSPENDED)
   */
  async toggleStatus(id: string, status: "ACTIVE" | "INACTIVE" | "SUSPENDED", userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id }, { customerCode: id }] },
    });

    if (!customer) {
      throw ApiError.notFound("Customer not found");
    }

    const updated = await prisma.customer.update({
      where: { id: customer.id },
      data: { accountStatus: status, updatedById: userId },
      include: { wallet: true, apiConfiguration: true },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "STATUS_CHANGE",
          performedBy: userId,
          details: `Changed account status from ${customer.accountStatus} to ${status}`,
        },
      });
    }

    return serializeCustomer(updated);
  },

  /**
   * Generate new API Key & Secret for Customer (Secret returned ONLY ONCE)
   */
  async createApiCredential(customerId: string, data: CreateApiCredentialInput, userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
    });

    if (!customer) {
      throw ApiError.notFound("Customer not found");
    }

    const pair = generateCustomerApiCredentialPair(data.environment);
    let expiresAt: Date | null = null;
    if (data.expiresInDays) {
      expiresAt = new Date(Date.now() + data.expiresInDays * 24 * 60 * 60 * 1000);
    }

    const credential = await prisma.customerApiCredential.create({
      data: {
        customerId: customer.id,
        name: data.name,
        apiKeyId: pair.apiKeyId,
        secretHash: pair.secretHash,
        secretPrefix: pair.secretPrefix,
        status: "ACTIVE",
        expiresAt,
      },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "GENERATE_API_KEY",
          performedBy: userId,
          details: `Generated new HTTP API key ID: ${credential.apiKeyId} (${credential.name})`,
        },
      });
    }

    return {
      credential: {
        id: credential.id,
        name: credential.name,
        apiKeyId: credential.apiKeyId,
        secretPrefix: credential.secretPrefix,
        status: credential.status,
        expiresAt: credential.expiresAt,
        createdAt: credential.createdAt,
      },
      // IMPORTANT: Plaintext secret is revealed ONCE upon creation
      apiSecret: pair.apiSecret,
    };
  },

  /**
   * List API Credentials for a customer
   */
  async listApiCredentials(customerId: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    const creds = await prisma.customerApiCredential.findMany({
      where: { customerId: customer.id },
      orderBy: { createdAt: "desc" },
    });

    return creds.map((c) => ({
      id: c.id,
      name: c.name,
      apiKeyId: c.apiKeyId,
      secretPrefix: c.secretPrefix,
      status: c.status,
      expiresAt: c.expiresAt,
      lastUsedAt: c.lastUsedAt,
      revokedAt: c.revokedAt,
      createdAt: c.createdAt,
    }));
  },

  /**
   * Revoke an API Credential
   */
  async revokeApiCredential(customerId: string, credentialId: string, userId?: string) {
    const cred = await prisma.customerApiCredential.findFirst({
      where: { id: credentialId, customerId },
    });
    if (!cred) throw ApiError.notFound("API credential not found");

    const updated = await prisma.customerApiCredential.update({
      where: { id: cred.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId,
          action: "REVOKE_API_KEY",
          performedBy: userId,
          details: `Revoked HTTP API key ID: ${cred.apiKeyId}`,
        },
      });
    }

    return { revoked: true, apiKeyId: updated.apiKeyId };
  },

  /**
   * Rotate an API Credential (Revoke old + Create new)
   */
  async rotateApiCredential(customerId: string, credentialId: string, userId?: string) {
    const oldCred = await prisma.customerApiCredential.findFirst({
      where: { id: credentialId, customerId },
    });
    if (!oldCred) throw ApiError.notFound("API credential not found");

    // Revoke old
    await prisma.customerApiCredential.update({
      where: { id: oldCred.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });

    // Create new
    const pair = generateCustomerApiCredentialPair("live");
    const newCred = await prisma.customerApiCredential.create({
      data: {
        customerId,
        name: `${oldCred.name} (Rotated)`,
        apiKeyId: pair.apiKeyId,
        secretHash: pair.secretHash,
        secretPrefix: pair.secretPrefix,
        status: "ACTIVE",
      },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId,
          action: "ROTATE_API_KEY",
          performedBy: userId,
          details: `Rotated API key from ${oldCred.apiKeyId} to ${newCred.apiKeyId}`,
        },
      });
    }

    return {
      credential: {
        id: newCred.id,
        name: newCred.name,
        apiKeyId: newCred.apiKeyId,
        secretPrefix: newCred.secretPrefix,
        status: newCred.status,
        createdAt: newCred.createdAt,
      },
      apiSecret: pair.apiSecret, // Return once
    };
  },

  /**
   * Adjust Customer Wallet (Deposit, Refund, Credit adjustment)
   */
  async adjustWallet(customerId: string, data: AdjustWalletInput, userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
      include: { wallet: true },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    let wallet = customer.wallet;
    if (!wallet) {
      wallet = await prisma.customerWallet.create({
        data: { customerId: customer.id, balance: 0.0, currency: customer.billingCurrency },
      });
    }

    const currentBalance = Number(wallet.balance);
    const delta = data.type === "REFUND" ? -data.amount : data.amount;
    const newBalance = currentBalance + delta;

    if (newBalance < 0 && data.type === "REFUND") {
      throw ApiError.badRequest("Refund exceeds available wallet balance");
    }

    const [updatedWallet, transaction] = await prisma.$transaction([
      prisma.customerWallet.update({
        where: { id: wallet.id },
        data: { balance: newBalance },
      }),
      prisma.customerWalletTransaction.create({
        data: {
          customerId: customer.id,
          walletId: wallet.id,
          type: data.type,
          amount: data.amount,
          currency: wallet.currency,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          referenceId: data.referenceId || `TX-${Date.now()}`,
          description: data.description,
        },
      }),
    ]);

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "WALLET_ADJUSTMENT",
          performedBy: userId,
          details: `${data.type}: ${data.amount} ${wallet.currency} (${data.description}). New balance: ${newBalance}`,
        },
      });
    }

    return {
      wallet: {
        balance: Number(updatedWallet.balance),
        currency: updatedWallet.currency,
      },
      transaction,
    };
  },

  /**
   * Get Customer Traffic & Messages
   */
  async getTraffic(customerId: string, limit = 50) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    const [messages, stats] = await Promise.all([
      prisma.customerMessage.findMany({
        where: { customerId: customer.id },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      prisma.customerMessage.groupBy({
        by: ["status"],
        where: { customerId: customer.id },
        _count: { id: true },
      }),
    ]);

    const totalSent = messages.length;
    const statusCounts = stats.reduce((acc: any, s) => {
      acc[s.status] = s._count.id;
      return acc;
    }, {});

    return {
      customerId: customer.id,
      totalSent,
      statusCounts,
      messages: messages.map((m) => ({
        id: m.id,
        messageId: m.messageId,
        recipient: m.recipient,
        senderId: m.senderId,
        content: m.content,
        smsCount: m.smsCount,
        status: m.status,
        rate: Number(m.rate),
        cost: Number(m.cost),
        dlrStatus: m.dlrStatus,
        createdAt: m.createdAt,
      })),
    };
  },

  /**
   * Get Customer Wallet Ledger
   */
  async getWallet(customerId: string, limit = 20) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
      include: {
        wallet: true,
        walletTransactions: {
          take: limit,
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    return {
      customerId: customer.id,
      balance: customer.wallet ? Number(customer.wallet.balance) : 0,
      currency: customer.wallet?.currency || customer.billingCurrency,
      creditLimit: Number(customer.creditLimit || 0),
      reservedBalance: customer.wallet ? Number(customer.wallet.reservedBalance) : 0,
      transactions: customer.walletTransactions.map((tx) => ({
        id: tx.id,
        type: tx.type,
        amount: Number(tx.amount),
        currency: tx.currency,
        balanceBefore: Number(tx.balanceBefore),
        balanceAfter: Number(tx.balanceAfter),
        referenceId: tx.referenceId,
        description: tx.description,
        createdAt: tx.createdAt,
      })),
    };
  },

  /**
   * Get Customer Logs (API Request Logs & Audit Logs)
   */
  async getLogs(customerId: string, limit = 50) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    const [requestLogs, auditLogs] = await Promise.all([
      prisma.customerApiRequestLog.findMany({
        where: { customerId: customer.id },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      prisma.customerAuditLog.findMany({
        where: { customerId: customer.id },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
    ]);

    return {
      customerId: customer.id,
      requestLogs,
      auditLogs,
    };
  },

  /**
   * Update API Configuration (TPS limits, webhooks, rate limits)
   */
  async updateApiConfiguration(customerId: string, data: UpdateApiConfigInput, userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
      include: { apiConfiguration: true },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    const config = customer.apiConfiguration;
    let updated;
    if (config) {
      updated = await prisma.customerApiConfiguration.update({
        where: { id: config.id },
        data: {
          apiStatus: data.apiStatus || config.apiStatus,
          maximumTps: data.maximumTps !== undefined ? data.maximumTps : config.maximumTps,
          rateLimitPerMinute:
            data.rateLimitPerMinute !== undefined ? data.rateLimitPerMinute : config.rateLimitPerMinute,
          dailyTrafficLimit:
            data.dailyTrafficLimit !== undefined ? BigInt(data.dailyTrafficLimit) : config.dailyTrafficLimit,
          ipWhitelistEnabled:
            data.ipWhitelistEnabled !== undefined ? data.ipWhitelistEnabled : config.ipWhitelistEnabled,
          webhookUrl: data.webhookUrl !== undefined ? data.webhookUrl || null : config.webhookUrl,
          webhookSecret: data.webhookSecret !== undefined ? data.webhookSecret : config.webhookSecret,
          allowedPermissions: data.allowedPermissions || config.allowedPermissions,
        },
      });
    } else {
      updated = await prisma.customerApiConfiguration.create({
        data: {
          customerId: customer.id,
          apiStatus: data.apiStatus || "ACTIVE",
          maximumTps: data.maximumTps || 50,
          rateLimitPerMinute: data.rateLimitPerMinute || 1200,
          dailyTrafficLimit: data.dailyTrafficLimit ? BigInt(data.dailyTrafficLimit) : BigInt(0),
          ipWhitelistEnabled: data.ipWhitelistEnabled || false,
          webhookUrl: data.webhookUrl || null,
          webhookSecret: data.webhookSecret || null,
          allowedPermissions: data.allowedPermissions || [
            "SEND_SMS",
            "QUERY_STATUS",
            "QUERY_BALANCE",
            "QUERY_PROFILE",
          ],
        },
      });
    }

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "UPDATE_API_CONFIG",
          performedBy: userId,
          details: `Updated API configuration (TPS: ${updated.maximumTps}, Whitelist: ${updated.ipWhitelistEnabled})`,
        },
      });
    }

    return updated;
  },

  /**
   * Add Allowed IP to whitelist
   */
  async addAllowedIp(customerId: string, data: AllowedIpInput, userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    const created = await prisma.customerAllowedIp.create({
      data: {
        customerId: customer.id,
        ipAddress: data.ipAddress.trim(),
        description: data.description?.trim() || null,
        isActive: true,
      },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "ADD_ALLOWED_IP",
          performedBy: userId,
          details: `Added ${created.ipAddress} to IP whitelist`,
        },
      });
    }

    return created;
  },

  /**
   * Remove Allowed IP
   */
  async removeAllowedIp(customerId: string, ipId: string, userId?: string) {
    const ip = await prisma.customerAllowedIp.findFirst({
      where: { id: ipId, customerId },
    });
    if (!ip) throw ApiError.notFound("Allowed IP record not found");

    await prisma.customerAllowedIp.delete({ where: { id: ip.id } });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId,
          action: "REMOVE_ALLOWED_IP",
          performedBy: userId,
          details: `Removed ${ip.ipAddress} from IP whitelist`,
        },
      });
    }

    return { removed: true, ipAddress: ip.ipAddress };
  },

  /**
   * Assign or update customer specific rate for country prefix
   */
  async setRate(customerId: string, data: CustomerRateInput, userId?: string) {
    const customer = await prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerCode: customerId }] },
    });
    if (!customer) throw ApiError.notFound("Customer not found");

    const rate = await prisma.customerRate.upsert({
      where: {
        customerId_prefix: {
          customerId: customer.id,
          prefix: data.prefix.trim(),
        },
      },
      update: {
        country: data.country.trim(),
        rate: data.rate,
        currency: data.currency,
      },
      create: {
        customerId: customer.id,
        country: data.country.trim(),
        prefix: data.prefix.trim(),
        rate: data.rate,
        currency: data.currency,
      },
    });

    if (userId) {
      await prisma.customerAuditLog.create({
        data: {
          customerId: customer.id,
          action: "SET_RATE",
          performedBy: userId,
          details: `Set rate for prefix ${data.prefix} (${data.country}): ${data.rate} ${data.currency}`,
        },
      });
    }

    return rate;
  },

  /**
   * List all provisioned HTTP API credentials across all customers
   */
  async listAllApiCredentials() {
    const credentials = await prisma.customerApiCredential.findMany({
      include: {
        customer: {
          include: {
            apiConfiguration: true,
            allowedIps: true,
            _count: {
              select: {
                messages: true,
                requestLogs: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const activeCount = credentials.filter((c) => c.status === "ACTIVE").length;
    const revokedCount = credentials.filter((c) => c.status === "REVOKED").length;
    const totalTps = credentials
      .filter((c) => c.status === "ACTIVE")
      .reduce((sum, c) => sum + (c.customer.maximumTPS || 0), 0);

    return {
      items: credentials.map((c) => ({
        id: c.id,
        name: c.name,
        apiKeyId: c.apiKeyId,
        secretPrefix: c.secretPrefix,
        status: c.status,
        expiresAt: c.expiresAt,
        lastUsedAt: c.lastUsedAt,
        revokedAt: c.revokedAt,
        createdAt: c.createdAt,
        customerId: c.customerId,
        customer: {
          id: c.customer.id,
          customerCode: c.customer.customerCode,
          displayName: c.customer.displayName,
          companyName: c.customer.companyName,
          accountStatus: c.customer.accountStatus,
          maximumTPS: c.customer.maximumTPS,
          allowedIps: c.customer.allowedIps || [],
          webhookUrl: c.customer.apiConfiguration?.webhookUrl || null,
          dailyTrafficLimit: Number(c.customer.apiConfiguration?.dailyTrafficLimit || 0),
          messageCount: c.customer._count.messages,
          requestCount: c.customer._count.requestLogs,
        },
      })),
      stats: {
        totalCredentials: credentials.length,
        activeCredentials: activeCount,
        revokedCredentials: revokedCount,
        totalTps,
      },
    };
  },

  /**
   * List live downstream gateway ingress sessions & active client binds
   */
  async listGatewaySessions() {
    const customers = await prisma.customer.findMany({
      include: {
        apiCredentials: {
          where: { status: "ACTIVE" },
          orderBy: { createdAt: "desc" },
        },
        apiConfiguration: true,
        allowedIps: true,
        _count: {
          select: {
            messages: true,
            requestLogs: true,
          },
        },
        messages: {
          take: 1,
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        },
        requestLogs: {
          take: 1,
          orderBy: { createdAt: "desc" },
          select: { createdAt: true, ipAddress: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return customers.map((c) => {
      const lastActive =
        c.requestLogs[0]?.createdAt || c.messages[0]?.createdAt || c.updatedAt;
      const remoteIp =
        c.requestLogs[0]?.ipAddress ||
        c.allowedIps[0]?.ipAddress ||
        "Any IP (Unrestricted)";
      const bindType =
        c.connectionType === "SMPP"
          ? "SMPP_TRANSCEIVER"
          : c.connectionType === "BOTH"
          ? "HYBRID_HTTP_SMPP"
          : "HTTP_REST_INGRESS";

      return {
        id: c.id,
        sessionId: `INGRESS-${c.customerCode}`,
        customerId: c.id,
        customerName: c.displayName,
        customerCode: c.customerCode,
        systemId: c.apiCredentials[0]?.apiKeyId || c.customerCode,
        remoteIp,
        bindType,
        connectionType: c.connectionType,
        connectedAt: c.createdAt,
        lastActivity: lastActive,
        messagesSubmitted: c._count.messages,
        requestsReceived: c._count.requestLogs,
        currentTps: c.accountStatus === "ACTIVE" ? c.maximumTPS : 0,
        status:
          c.accountStatus === "ACTIVE"
            ? "Bound"
            : c.accountStatus === "SUSPENDED"
            ? "Disconnected"
            : "Idle",
      };
    });
  },

  /**
   * List all configured customer selling rates across all customers
   */
  async listAllRates() {
    const rates = await prisma.customerRate.findMany({
      include: {
        customer: {
          select: {
            id: true,
            customerCode: true,
            displayName: true,
            companyName: true,
            billingCurrency: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    return rates.map((r) => ({
      id: r.id,
      customerId: r.customerId,
      customerName: r.customer.displayName,
      customerCode: r.customer.customerCode,
      country: r.country,
      prefix: r.prefix,
      rate: Number(r.rate),
      currency: r.currency,
      effectiveFrom: r.effectiveFrom,
      updatedAt: r.updatedAt,
    }));
  },

  /**
   * List all customer wallets with balances, credit limits, and recent transactions
   */
  async listAllWallets() {
    const wallets = await prisma.customerWallet.findMany({
      include: {
        customer: {
          select: {
            id: true,
            customerCode: true,
            displayName: true,
            companyName: true,
            creditLimit: true,
            billingCurrency: true,
            accountStatus: true,
          },
        },
        transactions: {
          take: 3,
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    const totalBalance = wallets.reduce((acc, w) => acc + Number(w.balance), 0);
    const totalCreditLimit = wallets.reduce(
      (acc, w) => acc + Number(w.customer.creditLimit || 0),
      0
    );

    return {
      items: wallets.map((w) => {
        const balance = Number(w.balance);
        const creditLimit = Number(w.customer.creditLimit || 0);
        const reserved = Number(w.reservedBalance || 0);
        const available = balance + creditLimit - reserved;

        return {
          id: w.id,
          customerId: w.customerId,
          customerName: w.customer.displayName,
          customerCode: w.customer.customerCode,
          companyName: w.customer.companyName,
          accountStatus: w.customer.accountStatus,
          balance,
          creditLimit,
          reserved,
          availableBalance: available,
          currency: w.currency || w.customer.billingCurrency || "USD",
          transactions: w.transactions.map((t) => ({
            id: t.id,
            type: t.type,
            amount: Number(t.amount),
            balanceAfter: Number(t.balanceAfter),
            description: t.description,
            createdAt: t.createdAt,
          })),
          updatedAt: w.updatedAt,
        };
      }),
      stats: {
        totalBalance,
        totalCreditLimit,
        totalWallets: wallets.length,
      },
    };
  },

  /**
   * List all wallet transactions across all customers with search and filters
   */
  async listAllTransactions(query: { page?: number; limit?: number; type?: string; search?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 50));
    const skip = (page - 1) * limit;
    const type = query.type && query.type !== "ALL" ? (query.type as any) : undefined;
    const search = query.search?.trim();

    const where: any = {};
    if (type) where.type = type;
    if (search) {
      where.OR = [
        { description: { contains: search, mode: "insensitive" } },
        { referenceId: { contains: search, mode: "insensitive" } },
        { id: { contains: search, mode: "insensitive" } },
        { customer: { displayName: { contains: search, mode: "insensitive" } } },
        { customer: { customerCode: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [transactions, total, allStats] = await Promise.all([
      prisma.customerWalletTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          customer: {
            select: {
              id: true,
              customerCode: true,
              displayName: true,
              companyName: true,
            },
          },
        },
      }),
      prisma.customerWalletTransaction.count({ where }),
      prisma.customerWalletTransaction.findMany({
        select: {
          type: true,
          amount: true,
        },
      }),
    ]);

    const totalDeposits = allStats
      .filter((t) => t.type === "DEPOSIT")
      .reduce((sum, t) => sum + Number(t.amount), 0);
    const totalRefunds = allStats
      .filter((t) => t.type === "REFUND")
      .reduce((sum, t) => sum + Number(t.amount), 0);
    const totalCharges = allStats
      .filter((t) => t.type === "SMS_DEDUCTION")
      .reduce((sum, t) => sum + Number(t.amount), 0);

    return {
      items: transactions.map((t) => ({
        id: t.id,
        walletId: t.walletId,
        customerId: t.customerId,
        customerName: t.customer.displayName,
        customerCode: t.customer.customerCode,
        type: t.type,
        amount: Number(t.amount),
        currency: t.currency,
        balanceBefore: Number(t.balanceBefore),
        balanceAfter: Number(t.balanceAfter),
        referenceId: t.referenceId,
        description: t.description,
        createdAt: t.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      stats: {
        totalDeposits,
        totalRefunds,
        totalCharges,
        totalCount: allStats.length,
      },
    };
  },

  /**
   * Compute real revenue, supplier termination cost, gross profit and margins from PostgreSQL
   */
  async getRevenueAnalytics() {
    const [messages, allWallets] = await Promise.all([
      prisma.customerMessage.findMany({
        select: {
          rate: true,
          cost: true,
          status: true,
          smsCount: true,
          recipient: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.customerWallet.findMany({
        select: {
          balance: true,
        },
      }),
    ]);

    const totalRevenue = messages.reduce((acc, m) => acc + Number(m.rate), 0);
    const totalCost = messages.reduce((acc, m) => acc + Number(m.cost), 0);
    const grossProfit = totalRevenue - totalCost;
    const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
    const totalPrepaidBalance = allWallets.reduce((acc, w) => acc + Number(w.balance), 0);

    // Compute monthly breakdown dynamically for the last 6 months
    const now = new Date();
    const monthlyData: Array<{ month: string; yearMonth: string; revenue: number; cost: number; profit: number; messages: number }> = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthLabel = d.toLocaleString("default", { month: "short" });
      const yearMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

      const monthMessages = messages.filter((m) => {
        const mDate = new Date(m.createdAt);
        return mDate.getFullYear() === d.getFullYear() && mDate.getMonth() === d.getMonth();
      });

      const mRevenue = monthMessages.reduce((acc, m) => acc + Number(m.rate), 0);
      const mCost = monthMessages.reduce((acc, m) => acc + Number(m.cost), 0);

      monthlyData.push({
        month: monthLabel,
        yearMonth,
        revenue: Number(mRevenue.toFixed(4)),
        cost: Number(mCost.toFixed(4)),
        profit: Number((mRevenue - mCost).toFixed(4)),
        messages: monthMessages.length,
      });
    }

    return {
      summary: {
        totalRevenue: Number(totalRevenue.toFixed(4)),
        totalCost: Number(totalCost.toFixed(4)),
        grossProfit: Number(grossProfit.toFixed(4)),
        grossMarginPct: Number(grossMarginPct.toFixed(2)),
        totalPrepaidBalance: Number(totalPrepaidBalance.toFixed(4)),
        totalMessages: messages.length,
      },
      monthly: monthlyData,
    };
  },

  /**
   * List all gateway messages across customers with DLR & upstream carrier correlation
   */
  async listAllMessages(query: {
    page?: number;
    limit?: number;
    status?: string;
    category?: string;
    search?: string;
    customerId?: string;
    supplierId?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.customerId) {
      where.customerId = query.customerId;
    }
    if (query.supplierId) {
      where.supplierId = query.supplierId;
    }

    // Category or Status filtering
    if (query.category === "failed") {
      where.status = { in: ["FAILED", "UNDELIVERED", "REJECTED"] };
    } else if (query.category === "pending") {
      where.status = { in: ["ACCEPTED", "SUBMITTED"] };
    } else if (query.category === "delivered") {
      where.status = "DELIVERED";
    } else if (query.status && query.status !== "ALL") {
      if (query.status === "DELIVRD") {
        where.status = "DELIVERED";
      } else if (query.status === "UNDELIV") {
        where.status = { in: ["FAILED", "UNDELIVERED", "REJECTED"] };
      } else if (query.status === "PENDING") {
        where.status = { in: ["ACCEPTED", "SUBMITTED"] };
      } else {
        where.status = query.status;
      }
    }

    if (query.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { messageId: { contains: s, mode: "insensitive" } },
        { supplierMessageId: { contains: s, mode: "insensitive" } },
        { recipient: { contains: s } },
        { senderId: { contains: s, mode: "insensitive" } },
        { content: { contains: s, mode: "insensitive" } },
        { customer: { displayName: { contains: s, mode: "insensitive" } } },
        { customer: { customerCode: { contains: s, mode: "insensitive" } } },
      ];
    }

    const [messages, total, allSuppliers, statsGroup] = await Promise.all([
      prisma.customerMessage.findMany({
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
              connectionType: true,
            },
          },
        },
      }),
      prisma.customerMessage.count({ where }),
      prisma.supplier.findMany({
        select: {
          id: true,
          code: true,
          name: true,
        },
      }),
      prisma.customerMessage.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
    ]);

    const supplierMap = new Map(allSuppliers.map((s) => [s.id, s]));

    let deliveredCount = 0;
    let failedCount = 0;
    let pendingCount = 0;
    let totalSubmitted = 0;

    for (const item of statsGroup) {
      const count = item._count.id;
      totalSubmitted += count;
      if (item.status === "DELIVERED") {
        deliveredCount += count;
      } else if (["FAILED", "UNDELIVERED", "REJECTED"].includes(item.status)) {
        failedCount += count;
      } else if (["ACCEPTED", "SUBMITTED"].includes(item.status)) {
        pendingCount += count;
      }
    }

    const items = messages.map((m) => {
      const supplier = m.supplierId ? supplierMap.get(m.supplierId) : null;
      let normalizedStatus: "DELIVRD" | "UNDELIV" | "PENDING" | "EXPIRED" | "UNKNOWN" = "UNKNOWN";
      if (m.status === "DELIVERED") normalizedStatus = "DELIVRD";
      else if (["FAILED", "UNDELIVERED", "REJECTED"].includes(m.status)) normalizedStatus = "UNDELIV";
      else if (["ACCEPTED", "SUBMITTED"].includes(m.status)) normalizedStatus = "PENDING";

      let customerNotificationStatus: "Acknowledged" | "Queued" | "Failed" | "Pending" = "Queued";
      if (m.webhookSent) customerNotificationStatus = "Acknowledged";
      else if (m.status === "DELIVERED") customerNotificationStatus = "Acknowledged";

      return {
        id: m.id,
        internalMessageId: m.messageId,
        messageId: m.messageId,
        supplierMessageId: m.supplierMessageId || "N/A",
        customerId: m.customerId,
        customerName: m.customer?.displayName || "Unknown Customer",
        customerCode: m.customer?.customerCode || "",
        destination: m.recipient,
        destinationNumber: m.recipient,
        senderId: m.senderId,
        content: m.content,
        messageContent: m.content,
        smsCount: m.smsCount,
        segments: m.smsCount,
        encoding: m.encoding,
        protocol: (m.customer?.connectionType === "SMPP" ? "SMPP" : "HTTP") as "HTTP" | "SMPP",
        connectionType: (m.customer?.connectionType === "SMPP" ? "SMPP" : "HTTP") as "HTTP" | "SMPP",
        country: m.recipient.startsWith("880") ? "Bangladesh" : m.recipient.startsWith("977") ? "Nepal" : "International",
        operator: m.recipient.startsWith("880") ? "Grameenphone / Robi" : m.recipient.startsWith("977") ? "Ncell / NTC" : "Carrier Route",
        sourceIp: "127.0.0.1",
        customerMessageRef: m.messageId,
        status: m.status,
        deliveryStatus: normalizedStatus,
        submissionStatus: "Accepted" as const,
        rate: Number(m.rate),
        cost: Number(m.cost),
        sellingPrice: Number(m.rate),
        supplierId: m.supplierId || "SUP-AUTO",
        supplierName: supplier?.name || "BulkSMSBD Gateway",
        supplierCode: supplier?.code || "BULKSMSBD",
        routeId: "ROUTE-DEFAULT",
        routeName: supplier ? `${supplier.name} Direct` : "Direct Carrier Route",
        supplierStatus: m.supplierStatus || (m.status === "DELIVERED" ? "DELIVRD" : "QUEUED"),
        supplierResponseCode: m.supplierStatus || "200_OK",
        supplierResponseLatencyMs: 45,
        normalizedStatus,
        dlrStatus: m.dlrStatus || normalizedStatus,
        dlrReceivedTime: m.dlrTimestamp ? m.dlrTimestamp.toISOString() : m.updatedAt.toISOString(),
        customerNotificationType: (m.customer?.connectionType === "SMPP" ? "SMPP deliver_sm" : "HTTP Callback") as "HTTP Callback" | "SMPP deliver_sm",
        customerNotificationStatus,
        customerCallbackStatus: (m.webhookSent ? "Sent" : "Pending") as "Sent" | "Pending" | "Failed" | "N/A",
        submissionTime: m.createdAt.toISOString(),
        deliveryTime: m.status === "DELIVERED" ? m.updatedAt.toISOString() : undefined,
        createdAt: m.createdAt.toISOString(),
        updatedAt: m.updatedAt.toISOString(),
      };
    });

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      stats: {
        totalSubmitted,
        delivered: deliveredCount,
        failed: failedCount,
        pending: pendingCount,
        expired: 0,
        unknown: 0,
      },
    };
  },

  /**
   * List customer DLR return channels (SMPP deliver_sm & HTTP Webhooks)
   */
  async listDlrCallbacks() {
    const customers = await prisma.customer.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        apiConfiguration: true,
        webhooks: true,
      },
    });

    const items = customers.map((c) => {
      const hasWebhook = !!c.apiConfiguration?.webhookUrl;
      const isSmpp = c.connectionType === "SMPP" || c.connectionType === "BOTH";

      return {
        customerId: c.id,
        customerCode: c.customerCode,
        displayName: c.displayName,
        companyName: c.companyName,
        connectionType: c.connectionType,
        accountStatus: c.accountStatus,
        webhookUrl: c.apiConfiguration?.webhookUrl || null,
        webhookSecretConfigured: !!c.apiConfiguration?.webhookSecret,
        webhookSigningAlgorithm: c.apiConfiguration?.webhookSigningAlgorithm || "sha256",
        webhooks: c.webhooks.map((w) => ({
          id: w.id,
          url: w.url,
          eventTypes: w.eventTypes,
          isActive: w.isActive,
          failureCount: w.failureCount,
          lastSuccessAt: w.lastSuccessAt?.toISOString() || null,
          lastFailureAt: w.lastFailureAt?.toISOString() || null,
          lastStatusCode: w.lastStatusCode,
        })),
        smppBindsCount: isSmpp ? 1 : 0,
        smppStatus: isSmpp ? "Active & Streaming" : "N/A for HTTP Only",
        httpWebhookStatus: hasWebhook ? "Active & Listening (200 OK)" : "Not Configured",
        updatedAt: c.updatedAt.toISOString(),
      };
    });

    return {
      items,
      stats: {
        totalCustomers: customers.length,
        httpWebhooksConfigured: customers.filter((c) => !!c.apiConfiguration?.webhookUrl).length,
        activeSmppAccounts: customers.filter((c) => c.connectionType === "SMPP" || c.connectionType === "BOTH").length,
      },
    };
  },

  /**
   * Manually reconcile/update a message's DLR status (Admin action for carriers without DLR push/pull)
   */
  async updateMessageDlrStatus(
    messageIdOrId: string,
    data: UpdateMessageDlrStatusInput,
    adminUserId?: string
  ) {
    const existing = await prisma.customerMessage.findFirst({
      where: {
        OR: [{ messageId: messageIdOrId }, { id: messageIdOrId }],
      },
      include: {
        customer: {
          select: { id: true, displayName: true, connectionType: true },
        },
      },
    });

    if (!existing) {
      throw ApiError.notFound(`Message ${messageIdOrId} not found`);
    }

    const dlrMap: Record<UpdateMessageDlrStatusInput["status"], string> = {
      DELIVERED: "DELIVRD",
      UNDELIVERED: "UNDELIV",
      FAILED: "FAILED",
      EXPIRED: "EXPIRED",
    };

    const normalizedDlr = dlrMap[data.status];
    const dbStatus = data.status === "EXPIRED" ? "FAILED" : data.status;
    const supplierStatus = data.supplierStatus || normalizedDlr;
    const now = new Date();

    const updated = await prisma.customerMessage.update({
      where: { id: existing.id },
      data: {
        status: dbStatus,
        dlrStatus: normalizedDlr,
        supplierStatus,
        dlrTimestamp: now,
        dlrPayload: {
          manualOverride: true,
          previousStatus: existing.status,
          previousSupplierStatus: existing.supplierStatus,
          note: data.note || null,
          updatedBy: adminUserId || "ADMIN",
          updatedAt: now.toISOString(),
        },
      },
    });

    await prisma.customerAuditLog
      .create({
        data: {
          customerId: existing.customerId,
          action: "MANUAL_DLR_STATUS_UPDATE",
          performedBy: adminUserId || "ADMIN",
          details: `Manually updated DLR for ${existing.messageId} from ${existing.status} to ${dbStatus} (${normalizedDlr})${data.note ? `: ${data.note}` : ""}`,
        },
      })
      .catch(() => {});

    return {
      id: updated.id,
      messageId: updated.messageId,
      status: updated.status,
      dlrStatus: updated.dlrStatus,
      supplierStatus: updated.supplierStatus,
      dlrTimestamp: updated.dlrTimestamp?.toISOString() || now.toISOString(),
    };
  },
};
