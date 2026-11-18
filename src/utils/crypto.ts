import crypto from "crypto";
import { env } from "../config/env.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96 bits recommended for GCM

// Derive 32-byte key from SUPPLIER_ENCRYPTION_KEY using SHA-256
function getEncryptionKey(): Buffer {
  return crypto.createHash("sha256").update(env.SUPPLIER_ENCRYPTION_KEY).digest();
}

export interface EncryptedData {
  encrypted: string;
  iv: string;
  authTag: string;
}

/**
 * Encrypt sensitive text using AES-256-GCM
 */
export function encryptCredential(plainText: string): EncryptedData {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(plainText, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");

  return {
    encrypted,
    iv: iv.toString("hex"),
    authTag,
  };
}

/**
 * Decrypt sensitive text using AES-256-GCM
 */
export function decryptCredential(encryptedHex: string, ivHex: string, authTagHex: string): string {
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(authTagHex, "hex");
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedHex, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    throw new Error("Failed to decrypt supplier credential");
  }
}

/**
 * Mask secret string for UI presentation (e.g. "••••••••••••")
 */
export function maskSecret(secret?: string | null): string {
  if (!secret) return "Not configured";
  return "••••••••••••";
}
