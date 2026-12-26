import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  JWT_ACCESS_SECRET: z.string().min(16).default("revox_telecom_jwt_access_secret_super_secure_key_2026"),
  JWT_REFRESH_SECRET: z.string().min(16).default("revox_telecom_jwt_refresh_secret_super_secure_key_2026"),
  ACCESS_TOKEN_EXPIRES_IN: z.string().default("15m"),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default("7d"),
  COOKIE_SECRET: z.string().min(16).default("revox_telecom_cookie_secret_key_2026"),
  SUPPLIER_ENCRYPTION_KEY: z.string().min(16).default("revox_supplier_aes256_secret_key_32bytes_long!"),
  SMPP_PORT: z.coerce.number().int().positive().default(2775),
  SMPP_HOST: z.string().default("0.0.0.0"),
  REDIS_ENABLED: z.string().default("true").transform((v) => v !== "false" && v !== "0"),
  REDIS_HOST: z.string().default("127.0.0.1"),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_USERNAME: z.string().optional().default(""),
  REDIS_PASSWORD: z.string().optional().default(""),
  REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
  REDIS_TLS: z.string().default("false").transform((v) => v === "true" || v === "1"),
  REDIS_CONNECTION_TIMEOUT: z.coerce.number().int().min(500).default(5000),
  REDIS_MAX_RETRIES: z.coerce.number().int().min(0).default(10),
  REDIS_KEY_PREFIX: z.string().default("revox:"),
  BULK_BATCH_SIZE: z.coerce.number().int().min(10).max(5000).default(500),
  BULK_MAX_MESSAGES_PER_REQUEST: z.coerce.number().int().min(1).max(200000).default(100000),
  QUEUE_OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(500),
  QUEUE_OUTBOX_BATCH_SIZE: z.coerce.number().int().min(10).max(2000).default(250),
  GLOBAL_PLATFORM_TPS: z.coerce.number().int().min(1).default(5000),
  LOG_LEVEL: z
    .enum(["error", "warn", "info", "debug"])
    .default(process.env.NODE_ENV === "production" ? "info" : "debug"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
