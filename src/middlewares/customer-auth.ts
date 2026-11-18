import { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { ApiError } from "../utils/api-error.js";
import { hashApiSecret } from "../utils/crypto.js";
import { ipWhitelistService } from "../modules/ip-whitelist/ip-whitelist.service.js";
import { getTrustedClientIp } from "../modules/ip-whitelist/ip-whitelist.middleware.js";

// Extend Express Request
declare global {
  namespace Express {
    interface Request {
      customer?: any;
      customerCredential?: any;
    }
  }
}

// In-memory sliding window rate limiter for Customer TPS enforcement
const tpsTracker = new Map<string, { count: number; windowStart: number }>();

function checkTpsLimit(customerId: string, maxTps: number): boolean {
  const now = Date.now();
  const entry = tpsTracker.get(customerId);

  if (!entry || now - entry.windowStart >= 1000) {
    tpsTracker.set(customerId, { count: 1, windowStart: now });
    return true;
  }

  if (entry.count >= maxTps) {
    return false; // Limit exceeded
  }

  entry.count++;
  return true;
}

export async function authenticateCustomerApiKey(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    let rawSecret: string | null = null;

    // 1. Check Authorization: Bearer <SECRET>
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      rawSecret = authHeader.slice(7).trim();
    } else if (req.headers["x-api-key"]) {
      rawSecret = String(req.headers["x-api-key"]).trim();
    } else if (req.query.api_key) {
      rawSecret = String(req.query.api_key).trim();
    }

    if (!rawSecret) {
      throw ApiError.unauthorized(
        "Missing API credentials. Provide Authorization: Bearer <API_SECRET> or X-API-Key header"
      );
    }

    // 2. Hash the candidate secret
    const secretHash = hashApiSecret(rawSecret);

    // 3. Find active credential in database
    const credential = await prisma.customerApiCredential.findFirst({
      where: {
        secretHash,
        status: "ACTIVE",
      },
      include: {
        customer: {
          include: {
            apiConfiguration: true,
            allowedIps: { where: { isActive: true } },
            wallet: true,
          },
        },
      },
    });

    if (!credential) {
      throw ApiError.unauthorized("Invalid, expired, or revoked API credentials");
    }

    if (credential.expiresAt && credential.expiresAt < new Date()) {
      await prisma.customerApiCredential.update({
        where: { id: credential.id },
        data: { status: "EXPIRED" },
      });
      throw ApiError.unauthorized("API credential has expired");
    }

    const customer = credential.customer;

    // 4. Check Customer Account Status
    if (customer.accountStatus === "SUSPENDED") {
      throw ApiError.forbidden("Customer account has been suspended. Contact support.");
    }
    if (customer.accountStatus !== "ACTIVE") {
      throw ApiError.forbidden("Customer account is inactive.");
    }

    // 5. Enforce Customer Ingress Security Policy (HTTP API IP Whitelisting)
    const clientIp = getTrustedClientIp(req);
    const ipCheck = await ipWhitelistService.verifyHttpApiAccess({
      customerId: customer.id,
      clientIp,
      requestPath: req.originalUrl || req.path,
    });

    if (!ipCheck.allowed) {
      res.status(403).json({
        success: false,
        error: {
          code: "IP_NOT_WHITELISTED",
          message: "Your source IP is not authorized to access this API.",
        },
      });
      return;
    }

    // 6. Enforce Per-Customer TPS Limit
    const apiConfig = customer.apiConfiguration;
    const maxTps = apiConfig?.maximumTps || customer.maximumTPS || 50;
    if (!checkTpsLimit(customer.id, maxTps)) {
      res.setHeader("Retry-After", "1");
      throw ApiError.tooManyRequests(
        `Customer TPS limit exceeded (${maxTps} req/s). Please throttle requests.`
      );
    }

    // Update lastUsedAt asynchronously
    prisma.customerApiCredential
      .update({
        where: { id: credential.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {});

    // Attach to request
    req.customer = customer;
    req.customerCredential = credential;
    next();
  } catch (err) {
    next(err);
  }
}
