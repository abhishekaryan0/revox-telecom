import { z } from "zod";
import ipaddr from "ipaddr.js";

/**
 * Validates whether a string is a valid IPv4/IPv6 address or valid CIDR subnet.
 */
export function isValidIpOrCidr(value: string): boolean {
  if (!value || typeof value !== "string") return false;
  const trimmed = value.trim();

  // Try standard IP
  if (ipaddr.isValid(trimmed)) return true;

  // Try CIDR
  try {
    ipaddr.parseCIDR(trimmed);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects whether an IP or CIDR is IPv4 or IPv6
 */
export function detectIpVersion(value: string): "IPV4" | "IPV6" {
  const trimmed = value.trim();
  if (ipaddr.isValid(trimmed)) {
    const addr = ipaddr.parse(trimmed);
    return addr.kind() === "ipv6" ? "IPV6" : "IPV4";
  }
  try {
    const [addr] = ipaddr.parseCIDR(trimmed);
    return addr.kind() === "ipv6" ? "IPV6" : "IPV4";
  } catch {
    return "IPV4";
  }
}

/**
 * Normalizes an IP or CIDR (e.g. removes surrounding spaces, normalizes IPv6 format)
 */
export function normalizeIpAddress(value: string): string {
  const trimmed = value.trim();
  if (ipaddr.isValid(trimmed)) {
    const addr = ipaddr.parse(trimmed);
    // If IPv4-mapped IPv6, extract IPv4
    if (addr.kind() === "ipv6" && (addr as ipaddr.IPv6).isIPv4MappedAddress()) {
      return (addr as ipaddr.IPv6).toIPv4Address().toString();
    }
    return addr.toString();
  }
  try {
    const [addr, mask] = ipaddr.parseCIDR(trimmed);
    if (addr.kind() === "ipv6" && (addr as ipaddr.IPv6).isIPv4MappedAddress()) {
      const ipv4 = (addr as ipaddr.IPv6).toIPv4Address();
      return `${ipv4.toString()}/${mask}`;
    }
    return `${addr.toString()}/${mask}`;
  } catch {
    return trimmed;
  }
}

export const createIpWhitelistSchema = z.object({
  customerId: z.string().uuid("Customer ID must be a valid UUID"),
  ipAddress: z
    .string()
    .min(1, "IP address or CIDR subnet is required")
    .refine(isValidIpOrCidr, {
      message:
        "Invalid IP address or CIDR subnet format. Accepts valid IPv4, IPv6, or CIDR (e.g., 103.45.67.89, 103.45.67.0/24, 2001:db8::/32)",
    }),
  targetProtocol: z.enum(["HTTP_API", "SMPP", "BOTH"]).default("BOTH"),
  description: z.string().max(255).optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).default("ACTIVE"),
  expiresAt: z.coerce.date().nullable().optional(),
});

export const updateIpWhitelistSchema = z.object({
  targetProtocol: z.enum(["HTTP_API", "SMPP", "BOTH"]).optional(),
  description: z.string().max(255).nullable().optional(),
  status: z.enum(["ACTIVE", "DISABLED", "EXPIRED"]).optional(),
  expiresAt: z.coerce.date().nullable().optional(),
});

export const toggleIpStatusSchema = z.object({
  status: z.enum(["ACTIVE", "DISABLED"]),
});

export const updateCustomerPolicySchema = z.object({
  smppWhitelistEnabled: z.boolean(),
  httpApiWhitelistEnabled: z.boolean(),
  defaultAction: z.enum(["DENY", "ALLOW"]).default("DENY"),
});

export const ipWhitelistQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  status: z.enum(["ALL", "ACTIVE", "DISABLED", "EXPIRED"]).default("ALL"),
  protocol: z.enum(["ALL", "HTTP_API", "SMPP", "BOTH"]).default("ALL"),
  customerId: z.string().uuid().optional(),
});

export const accessLogQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(50),
  customerId: z.string().uuid().optional(),
  decision: z.enum(["ALL", "ALLOWED", "BLOCKED"]).default("ALL"),
  protocol: z.enum(["ALL", "HTTP_API", "SMPP"]).default("ALL"),
  search: z.string().optional(),
});

export type CreateIpWhitelistInput = z.infer<typeof createIpWhitelistSchema>;
export type UpdateIpWhitelistInput = z.infer<typeof updateIpWhitelistSchema>;
export type UpdateCustomerPolicyInput = z.infer<typeof updateCustomerPolicySchema>;
export type IpWhitelistQueryParams = z.infer<typeof ipWhitelistQuerySchema>;
export type AccessLogQueryParams = z.infer<typeof accessLogQuerySchema>;
