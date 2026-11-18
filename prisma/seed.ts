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
        latencyMs: 0,
        dailyTraffic: BigInt(0),
        deliverySuccessRate: 100.0,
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

  // 4. Ensure NO dummy/mock/fictional suppliers exist in the database
  // Only the single documented supplier (EJOIN EIMS Gateway) is maintained
  const deletedDummies = await prisma.supplier.deleteMany({
    where: {
      code: {
        not: ejoinCode,
      },
    },
  });
  if (deletedDummies.count > 0) {
    console.log(`- Cleaned ${deletedDummies.count} dummy/unauthorized supplier records.`);
  }

  // 5. Record Audit Log
  await prisma.auditLog.create({
    data: {
      userId: admin.id,
      action: "SEED_SUPPLIERS",
      details: "Seeded documented supplier: EJOIN EIMS Gateway (SUP-EJOIN-EIMS) strictly per provided HTTP specification",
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
