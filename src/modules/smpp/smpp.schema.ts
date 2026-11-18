import { z } from "zod";

export const createSmppAccountSchema = z.object({
  customerId: z.string().uuid("Invalid customer ID"),
  accountName: z.string().min(2, "Account name must be at least 2 characters").max(100),
  systemId: z
    .string()
    .min(3, "System ID must be at least 3 characters")
    .max(16, "System ID cannot exceed 16 characters (SMPP 3.4 limit)")
    .regex(/^[a-zA-Z0-9_]+$/, "System ID must contain only alphanumeric characters and underscores")
    .optional(),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(32, "Password cannot exceed 32 characters")
    .optional(),
  bindType: z.enum(["Transceiver", "Transmitter", "Receiver", "All"]).optional().default("Transceiver"),
  bindTransmitterEnabled: z.boolean().optional(),
  bindReceiverEnabled: z.boolean().optional(),
  bindTransceiverEnabled: z.boolean().optional(),
  smppVersion: z.string().optional().default("3.4"),
  systemType: z.string().max(13).optional().nullable(),
  addressTon: z.number().int().min(0).max(6).optional().default(0),
  addressNpi: z.number().int().min(0).max(14).optional().default(0),
  addressRange: z.string().max(41).optional().nullable(),
  maxSessions: z.number().int().min(1).max(50).optional().default(1),
  tpsLimit: z.number().int().min(1).max(5000).optional().default(50),
  dailyMessageLimit: z.number().int().min(0).optional().nullable(),
  accountStatus: z.enum(["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"]).optional().default("ACTIVE"),
  ipWhitelistEnabled: z.boolean().optional().default(false),
  allowedIps: z.union([z.array(z.string()), z.string()]).optional(),
  allowedSenderIds: z.union([z.array(z.string()), z.string()]).optional(),
  allowedDestinations: z.union([z.array(z.string()), z.string()]).optional(),
  moEnabled: z.boolean().optional().default(false),
  mtEnabled: z.boolean().optional().default(true),
  dlrEnabled: z.boolean().optional().default(true),
  notes: z.string().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const updateSmppAccountSchema = z.object({
  accountName: z.string().min(2).max(100).optional(),
  bindTransmitterEnabled: z.boolean().optional(),
  bindReceiverEnabled: z.boolean().optional(),
  bindTransceiverEnabled: z.boolean().optional(),
  systemType: z.string().max(13).optional().nullable(),
  addressTon: z.number().int().min(0).max(6).optional(),
  addressNpi: z.number().int().min(0).max(14).optional(),
  addressRange: z.string().max(41).optional().nullable(),
  maxSessions: z.number().int().min(1).max(50).optional(),
  tpsLimit: z.number().int().min(1).max(5000).optional(),
  dailyMessageLimit: z.number().int().min(0).optional().nullable(),
  accountStatus: z.enum(["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"]).optional(),
  ipWhitelistEnabled: z.boolean().optional(),
  allowedIps: z.union([z.array(z.string()), z.string()]).optional(),
  allowedSenderIds: z.union([z.array(z.string()), z.string()]).optional(),
  allowedDestinations: z.union([z.array(z.string()), z.string()]).optional(),
  moEnabled: z.boolean().optional(),
  mtEnabled: z.boolean().optional(),
  dlrEnabled: z.boolean().optional(),
  notes: z.string().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const toggleSmppStatusSchema = z.object({
  status: z.enum(["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"]),
});

export const listSmppAccountsQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  search: z.string().optional(),
  status: z.string().optional(),
  customerId: z.string().optional(),
});

export const addAllowedIpSchema = z.object({
  ipAddress: z.string().min(7, "Invalid IP address").max(50),
  description: z.string().max(100).optional(),
});

export type CreateSmppAccountInput = z.infer<typeof createSmppAccountSchema>;
export type UpdateSmppAccountInput = z.infer<typeof updateSmppAccountSchema>;
