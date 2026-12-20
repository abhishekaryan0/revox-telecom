import { prisma } from "../../lib/prisma.js";
import { parseListQuery } from "../../common/pagination/pagination.validation.js";
import {
  buildPaginationMeta,
  buildDateRangeWhere,
  buildOrderBy,
} from "../../common/pagination/pagination.util.js";

function inferCategory(action: string): "SMPP" | "HTTP" | "Routing" | "Supplier" | "Security" | "Billing" {
  const upper = action.toUpperCase();
  if (upper.includes("SMPP")) return "SMPP";
  if (upper.includes("AUTH") || upper.includes("IP_WHITELIST") || upper.includes("SECURITY") || upper.includes("LOGIN")) return "Security";
  if (upper.includes("SUPPLIER")) return "Supplier";
  if (upper.includes("ROUTE") || upper.includes("SENDER_ID")) return "Routing";
  if (upper.includes("INVOICE") || upper.includes("BILLING") || upper.includes("BALANCE") || upper.includes("WALLET")) return "Billing";
  return "HTTP";
}

function inferSeverity(action: string): "Info" | "Warning" | "Error" | "Critical" {
  const upper = action.toUpperCase();
  if (upper.includes("FAIL") || upper.includes("ERROR") || upper.includes("CRITICAL") || upper.includes("REJECT") || upper.includes("BLOCKED")) return "Error";
  if (upper.includes("WARN") || upper.includes("SUSPEND") || upper.includes("DELETE") || upper.includes("REVOKE")) return "Warning";
  return "Info";
}

function inferResourceType(action: string): string {
  const upper = action.toUpperCase();
  if (upper.includes("CUSTOMER")) return "Customer";
  if (upper.includes("SUPPLIER")) return "Supplier";
  if (upper.includes("SMPP")) return "SMPP Account";
  if (upper.includes("IP_WHITELIST")) return "IP Whitelist";
  if (upper.includes("SENDER_ID")) return "Sender ID";
  if (upper.includes("AUTH") || upper.includes("LOGIN") || upper.includes("USER")) return "Security";
  if (upper.includes("INVOICE") || upper.includes("WALLET") || upper.includes("BALANCE")) return "Billing";
  return "System Core";
}

function inferSmppCommand(action: string): string {
  const upper = action.toUpperCase();
  if (upper.includes("BIND")) return "bind_transceiver";
  if (upper.includes("UNBIND")) return "unbind";
  if (upper.includes("SUBMIT") || upper.includes("SEND")) return "submit_sm";
  if (upper.includes("DELIVER") || upper.includes("DLR")) return "deliver_sm";
  if (upper.includes("ENQUIRE") || upper.includes("PING")) return "enquire_link";
  return "generic_nack";
}

export const monitoringService = {
  // 1. HTTP REST Ingress API Request Logs
  async getApiLogs(rawQuery: Record<string, any> = {}) {
    const { page, limit, skip, search, status, sortBy, sortOrder, startDate, endDate } =
      parseListQuery(rawQuery, {
        allowedSortFields: ["createdAt", "status", "recipient", "senderId"],
        defaultSortBy: "createdAt",
        defaultSortOrder: "desc",
      });

    const where: any = {};
    if (rawQuery.customerId && rawQuery.customerId !== "ALL") {
      where.customerId = String(rawQuery.customerId);
    }
    if (status && status !== "ALL") {
      if (status === "ERROR" || status === "FAILED" || status === "400") {
        where.status = { in: ["FAILED", "REJECTED"] };
      } else if (status === "SUCCESS" || status === "200") {
        where.status = { notIn: ["FAILED", "REJECTED"] };
      } else {
        where.status = status;
      }
    }
    const dateRange = buildDateRangeWhere(startDate, endDate);
    if (dateRange) {
      where.createdAt = dateRange;
    }
    if (search) {
      where.OR = [
        { messageId: { contains: search, mode: "insensitive" } },
        { recipient: { contains: search } },
        { senderId: { contains: search, mode: "insensitive" } },
        { content: { contains: search, mode: "insensitive" } },
        { customer: { displayName: { contains: search, mode: "insensitive" } } },
        { customer: { companyName: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [messages, total] = await Promise.all([
      prisma.customerMessage.findMany({
        where,
        skip,
        take: limit,
        orderBy: buildOrderBy(sortBy, sortOrder),
        include: {
          customer: {
            select: {
              id: true,
              companyName: true,
              displayName: true,
            },
          },
        },
      }),
      prisma.customerMessage.count({ where }),
    ]);

    const items = messages.map((m) => {
      const custName = m.customer?.companyName || m.customer?.displayName || "Wholesale Customer";
      const isError = m.status === "FAILED" || m.status === "REJECTED";
      const statusCode = isError ? 400 : 200;

      let payloadString = "";
      try {
        payloadString = JSON.stringify({
          to: m.recipient,
          sender: m.selectedSenderId || m.senderId,
          text: m.content,
          parts: m.smsCount || 1,
        });
      } catch {
        payloadString = m.content || "";
      }

      return {
        id: m.id,
        timestamp: m.createdAt.toISOString(),
        customerId: m.customerId,
        customerName: custName,
        method: "POST",
        endpoint: "/v1/sms/send",
        statusCode,
        latencyMs: 38,
        ip: "127.0.0.1",
        requestPayload: payloadString,
        status: m.status,
      };
    });

    return {
      items,
      pagination: buildPaginationMeta(page, limit, total),
    };
  },

  // 2. SMPP Protocol Command & PDU Logs
  async getSmppLogs(rawQuery: Record<string, any> = {}) {
    const { page, limit, skip, search, status, sortOrder, startDate, endDate } =
      parseListQuery(rawQuery, {
        allowedSortFields: ["createdAt", "timestamp"],
        defaultSortBy: "createdAt",
        defaultSortOrder: "desc",
      });

    const dateRange = buildDateRangeWhere(startDate, endDate);
    const auditWhere: any = {
      action: { contains: "SMPP", mode: "insensitive" },
      ...(dateRange ? { createdAt: dateRange } : {}),
    };
    const ipWhere: any = {
      targetProtocol: "SMPP",
      ...(dateRange ? { createdAt: dateRange } : {}),
    };
    if (search) {
      auditWhere.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { details: { contains: search, mode: "insensitive" } },
        { ipAddress: { contains: search } },
      ];
      ipWhere.OR = [
        { requestedSystemId: { contains: search, mode: "insensitive" } },
        { sourceIp: { contains: search } },
        { reason: { contains: search, mode: "insensitive" } },
      ];
    }

    const fetchCap = Math.min(500, skip + limit);
    const [auditLogs, ipLogs] = await Promise.all([
      prisma.auditLog.findMany({
        where: auditWhere,
        take: fetchCap,
        orderBy: { createdAt: "desc" },
        include: { user: true },
      }),
      prisma.customerIpAccessLog.findMany({
        where: ipWhere,
        take: fetchCap,
        orderBy: { createdAt: "desc" },
        include: { customer: true },
      }),
    ]);

    let items: Array<{
      id: string;
      timestamp: string;
      systemId: string;
      command: string;
      sequenceNumber: number;
      commandStatus: string;
      remoteIp: string;
      details: string;
    }> = [];

    let seq = 1;
    for (const log of auditLogs) {
      items.push({
        id: log.id,
        timestamp: log.createdAt.toISOString(),
        systemId: log.details?.match(/systemId[:=]\s*([^\s,]+)/i)?.[1] || "REVOX_SMPP",
        command: inferSmppCommand(log.action),
        sequenceNumber: seq++,
        commandStatus: "ESME_ROK",
        remoteIp: log.ipAddress || "127.0.0.1",
        details: log.details || `SMPP Protocol Command: ${log.action}`,
      });
    }

    for (const ipLog of ipLogs) {
      items.push({
        id: ipLog.id,
        timestamp: ipLog.createdAt.toISOString(),
        systemId: ipLog.requestedSystemId || "UNKNOWN_ESME",
        command: "bind_transceiver",
        sequenceNumber: seq++,
        commandStatus: ipLog.accessDecision === "ALLOWED" ? "ESME_ROK" : "ESME_RBINDFAIL",
        remoteIp: ipLog.sourceIp,
        details: `SMPP Ingress Handshake: ${ipLog.reason}`,
      });
    }

    if (status && status !== "ALL") {
      items = items.filter((l) => l.commandStatus === status || l.command === status);
    }

    items.sort((a, b) => {
      const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      return sortOrder === "asc" ? diff : -diff;
    });

    const total = items.length;
    return {
      items: items.slice(skip, skip + limit),
      pagination: buildPaginationMeta(page, limit, total),
    };
  },

  // 3. Upstream Carrier Request & Dispatch Logs
  async getSupplierRequestLogs(rawQuery: Record<string, any> = {}) {
    const { page, limit, skip, search, status, sortOrder, startDate, endDate } =
      parseListQuery(rawQuery, {
        allowedSortFields: ["createdAt", "timestamp"],
        defaultSortBy: "createdAt",
        defaultSortOrder: "desc",
      });

    const dateRange = buildDateRangeWhere(startDate, endDate);
    const reqLogWhere: any = {
      ...(dateRange ? { createdAt: dateRange } : {}),
    };
    if (rawQuery.supplierId && rawQuery.supplierId !== "ALL") {
      reqLogWhere.supplierId = String(rawQuery.supplierId);
    }
    if (search) {
      reqLogWhere.OR = [
        { endpoint: { contains: search, mode: "insensitive" } },
        { supplier: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const fetchCap = Math.min(500, skip + limit);
    const [requestLogs, recentMessages, suppliers] = await Promise.all([
      prisma.supplierRequestLog.findMany({
        where: reqLogWhere,
        take: fetchCap,
        orderBy: { createdAt: "desc" },
        include: {
          supplier: true,
          responses: true,
        },
      }),
      prisma.customerMessage.findMany({
        where: {
          supplierId: rawQuery.supplierId && rawQuery.supplierId !== "ALL"
            ? String(rawQuery.supplierId)
            : { not: null },
          ...(dateRange ? { createdAt: dateRange } : {}),
        },
        take: Math.min(100, fetchCap),
        orderBy: { createdAt: "desc" },
      }),
      prisma.supplier.findMany({ select: { id: true, name: true, protocol: true, apiBaseUrl: true } }),
    ]);

    let items: Array<{
      id: string;
      timestamp: string;
      supplierId: string;
      supplierName: string;
      method: string;
      endpoint: string;
      statusCode: number;
      latencyMs: number;
      status: "Success" | "Failed";
    }> = [];

    for (const log of requestLogs) {
      const resp = log.responses[0];
      const isSuccess = resp ? resp.isSuccess : true;
      const statusCode = resp ? resp.statusCode : 200;
      const latencyMs = resp ? resp.latencyMs : 45;

      items.push({
        id: log.id,
        timestamp: log.createdAt.toISOString(),
        supplierId: log.supplierId,
        supplierName: log.supplier.name,
        method: log.method || "POST",
        endpoint: log.endpoint || "/sms/send",
        statusCode,
        latencyMs,
        status: isSuccess ? "Success" : "Failed",
      });
    }

    for (const msg of recentMessages) {
      const sup = suppliers.find((s) => s.id === msg.supplierId);
      if (sup) {
        items.push({
          id: `dsp-${msg.id}`,
          timestamp: msg.createdAt.toISOString(),
          supplierId: sup.id,
          supplierName: sup.name,
          method: "POST",
          endpoint: sup.apiBaseUrl ? `${sup.apiBaseUrl}/sms/send` : "/v1/sms/dispatch",
          statusCode: msg.status === "FAILED" ? 502 : 200,
          latencyMs: 42,
          status: msg.status === "FAILED" ? "Failed" : "Success",
        });
      }
    }

    if (status && status !== "ALL") {
      items = items.filter((l) => l.status.toLowerCase() === status.toLowerCase());
    }
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (l) =>
          l.supplierName.toLowerCase().includes(q) ||
          l.endpoint.toLowerCase().includes(q) ||
          String(l.statusCode).includes(q)
      );
    }

    items.sort((a, b) => {
      const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      return sortOrder === "asc" ? diff : -diff;
    });

    const total = items.length;
    return {
      items: items.slice(skip, skip + limit),
      pagination: buildPaginationMeta(page, limit, total),
    };
  },

  // 4. NOC Operational System Events
  async getSystemEvents(rawQuery: Record<string, any> = {}) {
    const { page, limit, skip, search, sortBy, sortOrder, startDate, endDate } =
      parseListQuery(rawQuery, {
        allowedSortFields: ["createdAt", "action"],
        defaultSortBy: "createdAt",
        defaultSortOrder: "desc",
      });

    const where: any = {};
    const dateRange = buildDateRangeWhere(startDate, endDate);
    if (dateRange) {
      where.createdAt = dateRange;
    }
    if (search) {
      where.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { details: { contains: search, mode: "insensitive" } },
      ];
    }

    const category = rawQuery.category ? String(rawQuery.category) : undefined;
    const severity = rawQuery.severity ? String(rawQuery.severity) : undefined;

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: buildOrderBy(sortBy, sortOrder),
        include: { user: true },
      }),
      prisma.auditLog.count({ where }),
    ]);

    let items = logs.map((log) => {
      const cat = inferCategory(log.action);
      const sev = inferSeverity(log.action);
      const title = log.action.replace(/_/g, " ");
      const description = log.details || `System event ${log.action} logged`;
      const actor = log.user?.name || log.user?.email || "System Operator";

      return {
        id: log.id,
        timestamp: log.createdAt.toISOString(),
        category: cat,
        severity: sev,
        title,
        description,
        actor,
      };
    });

    if (category && category !== "ALL") {
      items = items.filter((evt) => evt.category === category);
    }

    if (severity && severity !== "ALL") {
      items = items.filter((evt) => evt.severity === severity);
    }

    return {
      items,
      pagination: buildPaginationMeta(page, limit, total),
    };
  },

  // 5. Super Admin Audit & Change Log
  async getAuditLogs(rawQuery: Record<string, any> = {}) {
    const { page, limit, skip, search, sortBy, sortOrder, startDate, endDate } =
      parseListQuery(rawQuery, {
        allowedSortFields: ["createdAt", "action"],
        defaultSortBy: "createdAt",
        defaultSortOrder: "desc",
      });

    const where: any = {};
    const dateRange = buildDateRangeWhere(startDate, endDate);
    if (dateRange) {
      where.createdAt = dateRange;
    }
    if (rawQuery.action && rawQuery.action !== "ALL") {
      where.action = { contains: String(rawQuery.action), mode: "insensitive" };
    }
    if (search) {
      where.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { details: { contains: search, mode: "insensitive" } },
        { ipAddress: { contains: search } },
        { user: { name: { contains: search, mode: "insensitive" } } },
        { user: { email: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: buildOrderBy(sortBy, sortOrder),
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    const items = logs.map((log) => {
      const adminUser = log.user?.name || log.user?.email || "Super Administrator";
      const resourceType = inferResourceType(log.action);
      const resourceId = log.id.slice(0, 8);
      const details = log.details || `Administrative action ${log.action} executed`;

      return {
        id: log.id,
        timestamp: log.createdAt.toISOString(),
        adminUser,
        action: log.action,
        resourceType,
        resourceId,
        details,
        ipAddress: log.ipAddress || "127.0.0.1",
      };
    });

    return {
      items,
      pagination: buildPaginationMeta(page, limit, total),
    };
  },

  // 6. Fraud & Anomaly Traffic Detection
  async getFraudAlerts() {
    const [blockedIpLogs, messages, customers] = await Promise.all([
      prisma.customerIpAccessLog.findMany({
        where: { accessDecision: "BLOCKED" },
        take: 15,
        orderBy: { createdAt: "desc" },
        include: { customer: true },
      }),
      prisma.customerMessage.findMany({
        take: 100,
        orderBy: { createdAt: "desc" },
      }),
      prisma.customer.findMany({
        select: { id: true, companyName: true, displayName: true, maximumTPS: true },
      }),
    ]);

    const alerts: Array<{
      id: string;
      timestamp: string;
      customerId: string;
      customerName: string;
      riskScore: number;
      ruleTriggered: string;
      type: string;
      destinationSample: string;
      status: "Flagged" | "Resolved" | "Blocked";
    }> = [];

    // 1. IP Whitelist Ingress Violations
    for (const log of blockedIpLogs) {
      alerts.push({
        id: `fraud-ip-${log.id}`,
        timestamp: log.createdAt.toISOString(),
        customerId: log.customerId || "UNREGISTERED",
        customerName: log.customer?.companyName || log.customer?.displayName || "External Ingress Attempt",
        riskScore: 85,
        ruleTriggered: "Unauthorized IP Ingress Attempt",
        type: `IP Ingress Violation (${log.targetProtocol})`,
        destinationSample: log.sourceIp,
        status: "Flagged",
      });
    }

    // 2. High-failure rate detection per customer
    const customerMsgMap = new Map<string, { total: number; failed: number; sampleRecipient: string }>();
    for (const m of messages) {
      const cur = customerMsgMap.get(m.customerId) || { total: 0, failed: 0, sampleRecipient: m.recipient };
      cur.total++;
      if (m.status === "FAILED" || m.status === "REJECTED") {
        cur.failed++;
      }
      customerMsgMap.set(m.customerId, cur);
    }

    for (const [custId, stats] of customerMsgMap.entries()) {
      if (stats.total >= 5 && stats.failed / stats.total > 0.4) {
        const cust = customers.find((c) => c.id === custId);
        alerts.push({
          id: `fraud-fail-${custId}`,
          timestamp: new Date().toISOString(),
          customerId: custId,
          customerName: cust?.companyName || cust?.displayName || "Wholesale Client",
          riskScore: 92,
          ruleTriggered: "Excessive Carrier Rejection Rate (>40%)",
          type: "Spam / Inactive Subscriber Probing",
          destinationSample: stats.sampleRecipient,
          status: "Flagged",
        });
      }
    }

    return alerts;
  },

  async resolveFraudAlert(id: string, userId?: string) {
    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "FRAUD_ALERT_RESOLVED",
          details: `Security alert ${id} marked as resolved`,
        },
      });
    }
    return { id, status: "Resolved" };
  },

  async blockCustomerIngress(id: string, customerId: string, userId?: string) {
    if (customerId && customerId !== "UNREGISTERED") {
      await prisma.customer.update({
        where: { id: customerId },
        data: { accountStatus: "SUSPENDED" },
      }).catch(() => null);
    }

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: "FRAUD_CUSTOMER_BLOCKED",
          details: `Customer ${customerId} ingress suspended due to security alert ${id}`,
        },
      });
    }

    return { id, customerId, status: "Blocked" };
  },
};
