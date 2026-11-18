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

// Generate secure API Key ID and Secret for Customers
function generateCustomerApiCredentialPair(environment = "live") {
  const apiKeyId = `rev_${environment}_${crypto.randomBytes(12).toString("hex")}`;
  const rawSecret = crypto.randomBytes(24).toString("base64url");
  const apiSecret = `rev_sec_${rawSecret}`;
  const secretHash = crypto.createHash("sha256").update(apiSecret.trim()).digest("hex");
  const secretPrefix = apiSecret.slice(0, 14);

  return {
    apiKeyId,
    apiSecret, // Returned ONLY ONCE upon creation
    secretHash,
    secretPrefix,
  };
}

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

  // 4. Seed Documented Supplier: BulkSMSBD Gateway
  // (Based strictly on BulkSMSBD HTTP Developer API specification)
  const bulksmsCode = "SUP-BULKSMS-BD";
  let bulksmsSupplier = await prisma.supplier.findUnique({ where: { code: bulksmsCode } });
  const bulksmsCreds = encryptCredential("01671080188.UHeW7JmxASJY0Bw6xQ");

  if (!bulksmsSupplier) {
    bulksmsSupplier = await prisma.supplier.create({
      data: {
        code: bulksmsCode,
        name: "BulkSMSBD Gateway",
        companyName: "Bulk SMS BD",
        country: "Bangladesh",
        supportedDestinations: ["880*"],
        protocol: "HTTP",
        apiBaseUrl: "https://isms.bulksmsbd.info",
        authMethod: "API_KEY",
        status: "ACTIVE",
        connectionStatus: "CONNECTED",
        defaultCurrency: "BDT",
        tpsLimit: 100,
        timeoutMs: 5000,
        retryCount: 3,
        dlrSupported: true,
        balanceMonitoring: true,
        currentTps: 0,
        latencyMs: 140,
        dailyTraffic: BigInt(0),
        deliverySuccessRate: 100.0,
        defaultSenderId: "8809604903051",
        notes: "Configured strictly according to BulkSMSBD Developer API. Live balance check: /api/checkbalance. SMS dispatch: /api/sendsms. Registered Phone: 01671080188.",
        metadata: {
          adapterType: "bulksmsbd",
          registeredPhone: "01671080188",
          senderId: "8809604903051",
          docReference: "BulkSMSBD Developer API",
        },
        createdById: admin.id,
        balance: {
          create: {
            balance: 586.5,
            giftBalance: 0,
            currency: "BDT",
            lowBalanceThreshold: 50.0,
            lastCheckedAt: new Date(),
            lastSyncStatus: "SUCCESS",
          },
        },
        connections: {
          create: [
            {
              name: "BulkSMSBD HTTPS REST Gateway",
              protocol: "HTTP",
              host: "isms.bulksmsbd.info",
              port: 443,
              endpointPath: "/api/sendsms",
              status: "CONNECTED",
              maxSessions: 10,
              latencyMs: 140,
            },
          ],
        },
        endpoints: {
          create: [
            {
              endpointType: "SEND_SMS",
              name: "BulkSMSBD Send SMS",
              httpMethod: "POST",
              path: "/api/sendsms",
              fullUrl: "https://isms.bulksmsbd.info/api/sendsms",
              timeoutMs: 5000,
            },
            {
              endpointType: "GET_BALANCE",
              name: "BulkSMSBD Check Balance",
              httpMethod: "GET",
              path: "/api/checkbalance",
              fullUrl: "https://isms.bulksmsbd.info/api/checkbalance",
              timeoutMs: 5000,
            },
          ],
        },
        dlrConfiguration: {
          create: {
            mode: "PUSH",
            callbackUrl: "https://api.revoxtelecom.com/v1/supplier/bulksmsbd/dlr",
            batchSize: 50,
          },
        },
        credentials: {
          create: {
            authMethod: "API_KEY",
            username: "01671080188",
            encryptedApiKey: bulksmsCreds.encrypted,
            iv: bulksmsCreds.iv,
            authTag: bulksmsCreds.authTag,
            isActive: true,
          },
        },
        routes: {
          create: [
            {
              routeName: "Bangladesh Direct Gateway",
              routeCode: "RT-BD-DIRECT",
              prefix: "880",
              priority: 1,
              weight: 100,
              costPerSms: 0.35,
              status: "Active",
            },
          ],
        },
      },
    });
    console.log(`- Seeded initial supplier: ${bulksmsSupplier.name} (${bulksmsSupplier.code})`);
  } else {
    console.log(`- Supplier ${bulksmsSupplier.name} (${bulksmsSupplier.code}) already exists.`);
  }

  // 5. Ensure NO dummy/mock/fictional suppliers exist in the database
  // Only genuine documented suppliers provided by user are allowed
  const legitimateCodes = [ejoinCode, bulksmsCode];
  const deletedDummies = await prisma.supplier.deleteMany({
    where: {
      code: {
        notIn: legitimateCodes,
      },
    },
  });
  if (deletedDummies.count > 0) {
    console.log(`- Cleaned ${deletedDummies.count} dummy/unauthorized supplier records.`);
  }

  // 6. Seed Exactly ONE Genuine Customer: Aryan
  const aryanCode = "CUST-ARYAN-01";
  let aryanCustomer = await prisma.customer.findUnique({ where: { customerCode: aryanCode } });

  if (!aryanCustomer) {
    const credPair = generateCustomerApiCredentialPair("live");
    aryanCustomer = await prisma.customer.create({
      data: {
        customerCode: aryanCode,
        displayName: "Aryan",
        companyName: "Aryan",
        country: "International",
        billingCurrency: "USD",
        connectionType: "HTTP",
        accountStatus: "ACTIVE",
        creditLimit: 0,
        maximumTPS: 50,
        notes: "Wholesale SMS Gateway customer Aryan. Provisioned with HTTP API credentials.",
        createdById: admin.id,
        apiConfiguration: {
          create: {
            apiStatus: "ACTIVE",
            apiVersion: "v1",
            allowedPermissions: ["SEND_SMS", "QUERY_STATUS", "QUERY_BALANCE", "QUERY_PROFILE"],
            maximumTps: 50,
            rateLimitPerMinute: 1200,
            dailyTrafficLimit: BigInt(0),
            ipWhitelistEnabled: false,
          },
        },
        wallet: {
          create: {
            balance: 0.0,
            currency: "USD",
            reservedBalance: 0.0,
          },
        },
        apiCredentials: {
          create: {
            name: "Primary HTTP API Key",
            apiKeyId: credPair.apiKeyId,
            secretHash: credPair.secretHash,
            secretPrefix: credPair.secretPrefix,
            status: "ACTIVE",
          },
        },
      },
    });
    console.log(`- Seeded initial customer: ${aryanCustomer.displayName} (${aryanCustomer.customerCode})`);
    console.log(`\n=================================================================`);
    console.log(`[ONE-TIME DISPLAY] CUSTOMER API CREDENTIALS GENERATED FOR: Aryan`);
    console.log(`Customer Code: ${aryanCustomer.customerCode}`);
    console.log(`API Key ID:    ${credPair.apiKeyId}`);
    console.log(`API Secret:    ${credPair.apiSecret}`);
    console.log(`Authorization: Bearer ${credPair.apiSecret}`);
    console.log(`(Store this secret securely. It is hashed in PostgreSQL and cannot be retrieved again)`);
    console.log(`=================================================================\n`);
  } else {
    console.log(`- Customer ${aryanCustomer.displayName} (${aryanCustomer.customerCode}) already exists.`);
  }

  // Ensure NO other dummy/sample customers exist
  const deletedDummyCustomers = await prisma.customer.deleteMany({
    where: {
      customerCode: {
        not: aryanCode,
      },
    },
  });
  if (deletedDummyCustomers.count > 0) {
    console.log(`- Removed ${deletedDummyCustomers.count} unauthorized/dummy customer records.`);
  }

  // 7. Seed Exactly ONE Test Sender ID: REVOXTEST (Section 10 Compliance)
  if (process.env.NODE_ENV !== "production") {
    const existingTestSender = await prisma.senderId.findFirst({
      where: { senderId: "REVOXTEST" },
    });

    if (!existingTestSender) {
      await prisma.senderId.create({
        data: {
          senderId: "REVOXTEST",
          displayName: "RevoxTelecom Test Sender",
          description: "Test-only sender identity for validating the Sender ID Management module.",
          senderType: "ALPHANUMERIC",
          messageCategory: "OTP",
          approvalStatus: "TEST_ONLY",
          operationalStatus: "INACTIVE",
          isTest: true,
          isProductionEligible: false,
          countryCode: null,
          registrationReference: null,
          approvalDate: null,
          expiryDate: null,
          internalNotes: "System test seed. Strictly non-production.",
          createdBy: admin.id,
        },
      });
      console.log("- Seeded exactly one test-only sender ID: REVOXTEST (TEST_ONLY, INACTIVE).");
    } else {
      await prisma.senderId.update({
        where: { id: existingTestSender.id },
        data: {
          displayName: "RevoxTelecom Test Sender",
          description: "Test-only sender identity for validating the Sender ID Management module.",
          senderType: "ALPHANUMERIC",
          messageCategory: "OTP",
          approvalStatus: "TEST_ONLY",
          operationalStatus: "INACTIVE",
          isTest: true,
          isProductionEligible: false,
        },
      });
      console.log("- Verified test sender ID REVOXTEST already exists (idempotently preserved).");
    }
  }

  // 8. Record Audit Log
  await prisma.auditLog.create({
    data: {
      userId: admin.id,
      action: "SEED_DATABASE",
      details: "Seeded initial suppliers (EJOIN, BulkSMSBD), genuine customer Aryan, and REVOXTEST",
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
