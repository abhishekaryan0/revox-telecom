import { Request, Response, NextFunction } from "express";
import { ipWhitelistService, normalizeClientIp, isIpMatch } from "./ip-whitelist.service.js";
import { ApiError } from "../../utils/api-error.js";

// Parse configured trusted proxies list from environment or defaults
function getTrustedProxyList(): string[] {
  const envProxies = process.env.TRUSTED_PROXIES;
  if (envProxies) {
    return envProxies
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  }
  // Default to standard loopback and private Docker/local reverse proxies
  return ["127.0.0.1", "::1", "localhost", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
}

/**
 * Checks if a given IP address matches any of the configured trusted proxies
 */
export function isTrustedProxy(ip: string): boolean {
  if (!ip) return false;
  const clean = normalizeClientIp(ip);
  const trustedList = getTrustedProxyList();

  return trustedList.some((trusted) => {
    return isIpMatch(clean, trusted);
  });
}

/**
 * Resolves the genuine, trusted client IP address.
 *
 * Security rules:
 * 1. Checks immediate TCP socket address (req.socket.remoteAddress).
 * 2. If immediate socket is NOT a trusted proxy, client-supplied headers (X-Forwarded-For, X-Real-IP)
 *    are STRICTLY IGNORED to prevent client IP spoofing.
 * 3. If immediate socket IS a trusted proxy (e.g. NGINX, AWS ALB, Cloudflare), traverses
 *    X-Forwarded-For chain from right to left, stripping trusted proxies until the genuine client IP is reached.
 */
export function getTrustedClientIp(req: Request): string {
  const socketIp = normalizeClientIp(req.socket.remoteAddress || "");

  // If socket IP is empty or untrusted, return socket IP directly (do NOT trust X-Forwarded-For)
  if (!socketIp || !isTrustedProxy(socketIp)) {
    return socketIp;
  }

  // Socket is a trusted proxy: we may inspect forwarded headers
  const xForwardedFor = req.headers["x-forwarded-for"];
  if (typeof xForwardedFor === "string" && xForwardedFor.trim()) {
    const hops = xForwardedFor
      .split(",")
      .map((h) => normalizeClientIp(h.trim()))
      .filter(Boolean);

    // Step backwards from right to left
    for (let i = hops.length - 1; i >= 0; i--) {
      const hop = hops[i];
      if (hop && !isTrustedProxy(hop)) {
        return hop; // Found the real client IP before entering trusted proxy perimeter
      }
    }

    // If all hops are trusted proxies, fallback to leftmost hop or socket
    if (hops.length > 0 && hops[0]) {
      return hops[0];
    }
  }

  const xRealIp = req.headers["x-real-ip"];
  if (typeof xRealIp === "string" && xRealIp.trim()) {
    const cleanRealIp = normalizeClientIp(xRealIp.trim());
    if (cleanRealIp) return cleanRealIp;
  }

  return socketIp;
}

/**
 * Reusable Express Middleware for Customer HTTP API Ingress IP Enforcement
 */
export async function enforceCustomerHttpIpWhitelist(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const customer = (req as any).customer;

    if (!customer || !customer.id) {
      throw ApiError.unauthorized("Authentication required prior to IP whitelist enforcement");
    }

    const clientIp = getTrustedClientIp(req);

    if (!clientIp) {
      res.status(403).json({
        success: false,
        error: {
          code: "IP_NOT_WHITELISTED",
          message: "Your source IP is not authorized to access this API.",
        },
      });
      return;
    }

    const result = await ipWhitelistService.verifyHttpApiAccess({
      customerId: customer.id,
      clientIp,
      requestPath: req.originalUrl || req.path,
    });

    if (!result.allowed) {
      res.status(403).json({
        success: false,
        error: {
          code: "IP_NOT_WHITELISTED",
          message: "Your source IP is not authorized to access this API.",
        },
      });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}
