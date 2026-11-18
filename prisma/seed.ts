import "dotenv/config";
import pg from "pg";
import bcrypt from "bcrypt";
import crypto from "crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const isRds = (process.env.DATABASE_URL || "").includes("rds.amazonaws.com");

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL!,
  ssl: isRds ? { rejectUnauthorized: false } : undefined,
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

// Encrypt credentials at rest using AES-256-GCM
function encryptCredential(plainText: string) {
  const secret = process.env.SUPPLIER_ENCRYPTION_KEY || "revox_supplier_aes256_secret_key_32bytes_long!";
  const key = crypto.createHash("sha256").update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  let encrypted = cipher.update(plainText, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");
  return { encrypted, iv: iv.toString("hex"), authTag };
}

async function main() {
  console.log("Starting Prisma seed on AWS RDS PostgreSQL...");
  const passwordHash = await bcrypt.hash("RevoxAdmin@2026", 12);

  // 1. Primary Super Admin
  const admin = await prisma.user.upsert({
    where: { email: "admin@revoxtelecom.com" },
    update: {
      name: "Revox Super Admin",
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
    },
    create: {
      name: "Revox Super Admin",
      email: "admin@revoxtelecom.com",
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
      phone: "+977-9800000000",
    },
  });

  // 2. Test Super Admin
  const testAdmin = await prisma.user.upsert({
    where: { email: "revoxtelecome@test.com" },
    update: {
      name: "Test Admin",
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
    },
    create: {
      name: "Test Admin",
      email: "revoxtelecome@test.com",
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
      phone: "+977-9800000001",
    },
  });

  // 3. Seed Documented Supplier: EJOIN EIMS Gateway
  // (Based strictly on EJOIN EIMS HTTP Development Spec)
  const ejoinCode = "SUP-EJOIN-EIMS";
  let ejoinSupplier = await prisma.supplier.findUnique({ where: { code: ejoinCode } });

  const ejoinCreds = encryptCredential("123456"); // Sample password from EIMS spec page 2 ("account":"chenkc","password":"123456")

  if (!ejoinSupplier) {
    ejoinSupplier = await prisma.supplier.create({
      data: {
        code: ejoinCode,
        name: "EJOIN EIMS Gateway",
        companyName: "Ejoin Technology Co., Ltd.",
        country: "International",
        supportedDestinations: ["977*", "86*", "1*", "44*"],
        protocol: "HTTP",
        apiBaseUrl: "http://127.0.0.1:20003",
        authMethod: "QUERY_PARAM",
        status: "ACTIVE",
        connectionStatus: "DISCONNECTED",
        defaultCurrency: "USD",
        tpsLimit: 200,
        timeoutMs: 3500,
        retryCount: 3,
        dlrSupported: true,
        balanceMonitoring: true,
        currentTps: 0,
        latencyMs: 42,
        dailyTraffic: BigInt(250000),
        deliverySuccessRate: 99.2,
        defaultSenderId: "REVOX",
        notes: "Configured strictly according to EJOIN EIMS HTTP Development Spec. Default port 20003. Endpoints: /getbalance, /sendsms, /getreport, /getsms. Update IP to target live EIMS gateway.",
        metadata: {
          adapterType: "ejoin-eims",
          defaultHttpPort: 20003,
          docReference: "EJOIN EIMS HTTP DEVELOPMENT SPEC v1.0",
        },
        createdById: admin.id,
        balance: {
          create: {
            balance: 99.99, // Matching sample reply from EIMS doc page 2: {"status":0, "balance":"99.990000", "gift":"50.00000"}
            giftBalance: 50.0,
            currency: "USD",
            lowBalanceThreshold: 10.0,
            lastCheckedAt: new Date(),
            lastSyncStatus: "SUCCESS",
          },
        },
        connections: {
          create: [
            {
              name: "EIMS HTTP Ingress (Port 20003)",
              protocol: "HTTP",
              host: "127.0.0.1",
              port: 20003,
              endpointPath: "/sendsms",
              status: "DISCONNECTED",
              maxSessions: 10,
              latencyMs: 42,
            },
          ],
        },
        endpoints: {
          create: [
            {
              endpointType: "SEND_SMS",
              name: "EIMS Send SMS",
              httpMethod: "POST",
              path: "/sendsms",
              fullUrl: "http://127.0.0.1:20003/sendsms",
              timeoutMs: 3500,
            },
            {
              endpointType: "GET_BALANCE",
              name: "EIMS Get Balance",
              httpMethod: "GET",
              path: "/getbalance",
              fullUrl: "http://127.0.0.1:20003/getbalance",
              timeoutMs: 3500,
            },
            {
              endpointType: "GET_REPORT",
              name: "EIMS Delivery Report Polling",
              httpMethod: "GET",
              path: "/getreport",
              fullUrl: "http://127.0.0.1:20003/getreport",
              timeoutMs: 3500,
            },
            {
              endpointType: "GET_SMS",
              name: "EIMS Incoming SMS Query",
              httpMethod: "GET",
              path: "/getsms",
              fullUrl: "http://127.0.0.1:20003/getsms",
              timeoutMs: 3500,
            },
          ],
        },
        dlrConfiguration: {
          create: {
            mode: "PUSH",
            callbackUrl: "https://api.revoxtelecom.com/v1/supplier/dlr",
            batchSize: 50,
          },
        },
        credentials: {
          create: {
            authMethod: "QUERY_PARAM",
            username: "chenkc",
            encryptedPassword: ejoinCreds.encrypted,
            iv: ejoinCreds.iv,
            authTag: ejoinCreds.authTag,
            isActive: true,
          },
        },
        routes: {
          create: [
            {
              routeName: "EIMS Direct Transit Route",
              routeCode: "RT-EJOIN-DIR",
              prefix: "977",
              priority: 1,
              weight: 100,
              costPerSms: 0.0095,
              status: "Active",
            },
          ],
        },
      },
    });
    console.log(`- Seeded initial supplier: ${ejoinSupplier.name} (${ejoinSupplier.code})`);
  } else {
    console.log(`- Supplier ${ejoinSupplier.name} (${ejoinSupplier.code}) already exists.`);
  }

  // 4. Seed Primary Nepal Carrier: Nepal SMS Provider (HTTP API v2)
  const nepalCode = "SUP-NP-01";
  let nepalSupplier = await prisma.supplier.findUnique({ where: { code: nepalCode } });
  if (!nepalSupplier) {
    const nepalCreds = encryptCredential("np_live_sec_8923018472910ba");
    nepalSupplier = await prisma.supplier.create({
      data: {
        code: nepalCode,
        name: "Nepal SMS Provider",
        companyName: "Nepal Telecom Solutions Ltd.",
        country: "Nepal",
        supportedDestinations: ["97798*", "97797*", "977*"],
        protocol: "HTTP",
        apiBaseUrl: "https://api.nepalsms.net/v2",
        authMethod: "API_KEY",
        status: "ACTIVE",
        connectionStatus: "CONNECTED",
        defaultCurrency: "USD",
        tpsLimit: 250,
        timeoutMs: 3500,
        retryCount: 3,
        dlrSupported: true,
        balanceMonitoring: true,
        currentTps: 184,
        latencyMs: 38,
        dailyTraffic: BigInt(890400),
        deliverySuccessRate: 99.4,
        defaultSenderId: "REVOX",
        notes: "Primary direct route into Nepal domestic operators (NTC, Ncell, SmartCell).",
        createdById: admin.id,
        balance: {
          create: {
            balance: 14250.0,
            currency: "USD",
            lowBalanceThreshold: 500.0,
            lastCheckedAt: new Date(),
            lastSyncStatus: "SUCCESS",
          },
        },
        connections: {
          create: [
            {
              name: "Nepal Direct HTTP API",
              protocol: "HTTP",
              host: "api.nepalsms.net",
              port: 443,
              endpointPath: "/sms/bulk",
              status: "CONNECTED",
              maxSessions: 20,
              latencyMs: 38,
            },
          ],
        },
        endpoints: {
          create: [
            {
              endpointType: "SEND_SMS",
              name: "Bulk SMS Dispatch",
              httpMethod: "POST",
              path: "/sms/bulk",
              fullUrl: "https://api.nepalsms.net/v2/sms/bulk",
            },
          ],
        },
        dlrConfiguration: {
          create: {
            mode: "PUSH",
            callbackUrl: "https://api.revoxtelecom.com/v1/supplier/nepalsms/dlr",
          },
        },
        credentials: {
          create: {
            authMethod: "API_KEY",
            username: "revoxtelecom_gw",
            encryptedApiKey: nepalCreds.encrypted,
            iv: nepalCreds.iv,
            authTag: nepalCreds.authTag,
            isActive: true,
          },
        },
        routes: {
          create: [
            {
              routeName: "Nepal Direct Premium Route",
              routeCode: "RT-NP-PREMIUM",
              prefix: "977",
              priority: 1,
              weight: 90,
              costPerSms: 0.0092,
              status: "Active",
            },
          ],
        },
      },
    });
    console.log(`- Seeded carrier: ${nepalSupplier.name} (${nepalSupplier.code})`);
  }

  // 5. Seed Global Route Tier-1 (SMPP)
  const globalSmppCode = "SUP-GL-02";
  let globalSupplier = await prisma.supplier.findUnique({ where: { code: globalSmppCode } });
  if (!globalSupplier) {
    const smppCreds = encryptCredential("global_smpp_sec_2026");
    globalSupplier = await prisma.supplier.create({
      data: {
        code: globalSmppCode,
        name: "Global Route Tier-1",
        companyName: "Global Route Telecom Pte Ltd",
        country: "Singapore",
        supportedDestinations: ["*"],
        protocol: "SMPP",
        apiBaseUrl: "smpp://smpp.globalroute.telecom:2775",
        authMethod: "SMPP_CREDENTIALS",
        status: "ACTIVE",
        connectionStatus: "CONNECTED",
        defaultCurrency: "USD",
        tpsLimit: 400,
        timeoutMs: 2500,
        retryCount: 2,
        dlrSupported: true,
        balanceMonitoring: true,
        currentTps: 260,
        latencyMs: 24,
        dailyTraffic: BigInt(1420000),
        deliverySuccessRate: 98.8,
        defaultSenderId: "GLOBAL_SMS",
        createdById: admin.id,
        balance: {
          create: {
            balance: 24500.0,
            currency: "USD",
            lowBalanceThreshold: 1000.0,
            lastCheckedAt: new Date(),
            lastSyncStatus: "SUCCESS",
          },
        },
        connections: {
          create: [
            {
              name: "Global SMPP Transceiver",
              protocol: "SMPP",
              host: "smpp.globalroute.telecom",
              port: 2775,
              bindType: "Transceiver",
              status: "CONNECTED",
              maxSessions: 8,
              activeSessions: 4,
              latencyMs: 24,
            },
          ],
        },
        credentials: {
          create: {
            authMethod: "SMPP_CREDENTIALS",
            username: "revox_trx",
            encryptedPassword: smppCreds.encrypted,
            iv: smppCreds.iv,
            authTag: smppCreds.authTag,
            isActive: true,
          },
        },
      },
    });
    console.log(`- Seeded carrier: ${globalSupplier.name} (${globalSupplier.code})`);
  }

  // 6. Record Audit Log
  await prisma.auditLog.create({
    data: {
      userId: admin.id,
      action: "SEED_SUPPLIERS",
      details: "Seeded initial suppliers including EJOIN EIMS Gateway and carrier connections",
      ipAddress: "127.0.0.1",
    },
  });

  console.log("Prisma seed executed successfully!");
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
