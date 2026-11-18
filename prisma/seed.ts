import "dotenv/config";
import pg from "pg";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const isRds = (process.env.DATABASE_URL || "").includes("rds.amazonaws.com");

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL!,
  ssl: isRds ? { rejectUnauthorized: false } : undefined,
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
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

  // 2. Test Super Admin (matching user request example)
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

  // 3. Initial Audit Log
  await prisma.auditLog.create({
    data: {
      userId: admin.id,
      action: "SYSTEM_SEED",
      details: "Database seeded with initial Super Admin accounts on AWS RDS",
      ipAddress: "127.0.0.1",
      userAgent: "Prisma Seed Script",
    },
  });

  console.log("Seed completed successfully on AWS RDS:");
  console.log(`- ${admin.email} (Role: ${admin.role})`);
  console.log(`- ${testAdmin.email} (Role: ${testAdmin.role})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
