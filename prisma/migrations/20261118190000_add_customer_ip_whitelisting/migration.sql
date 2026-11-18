-- CreateEnum
CREATE TYPE "IpVersion" AS ENUM ('IPV4', 'IPV6');

-- CreateEnum
CREATE TYPE "IpTargetProtocol" AS ENUM ('HTTP_API', 'SMPP', 'BOTH');

-- CreateEnum
CREATE TYPE "IpWhitelistStatus" AS ENUM ('ACTIVE', 'DISABLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "IpAccessDecision" AS ENUM ('ALLOWED', 'BLOCKED');

-- CreateTable
CREATE TABLE "customer_ip_whitelists" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "ip_address" TEXT NOT NULL,
    "ip_version" "IpVersion" NOT NULL DEFAULT 'IPV4',
    "target_protocol" "IpTargetProtocol" NOT NULL DEFAULT 'BOTH',
    "description" TEXT,
    "status" "IpWhitelistStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3),
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "customer_ip_whitelists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_ip_security_policies" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "smpp_whitelist_enabled" BOOLEAN NOT NULL DEFAULT false,
    "http_api_whitelist_enabled" BOOLEAN NOT NULL DEFAULT false,
    "default_action" TEXT NOT NULL DEFAULT 'DENY',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_ip_security_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_ip_access_logs" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT,
    "whitelist_entry_id" TEXT,
    "source_ip" TEXT NOT NULL,
    "target_protocol" "IpTargetProtocol" NOT NULL,
    "request_path" TEXT,
    "requested_system_id" TEXT,
    "access_decision" "IpAccessDecision" NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_ip_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_ip_audit_logs" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT,
    "whitelist_entry_id" TEXT,
    "performed_by" TEXT,
    "action" TEXT NOT NULL,
    "previous_values" JSONB,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_ip_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_ip_whitelists_customer_id_idx" ON "customer_ip_whitelists"("customer_id");
CREATE INDEX "customer_ip_whitelists_ip_address_idx" ON "customer_ip_whitelists"("ip_address");
CREATE INDEX "customer_ip_whitelists_status_idx" ON "customer_ip_whitelists"("status");
CREATE INDEX "customer_ip_whitelists_target_protocol_idx" ON "customer_ip_whitelists"("target_protocol");
CREATE UNIQUE INDEX "unique_active_customer_ip_protocol" ON "customer_ip_whitelists"("customer_id", "ip_address", "target_protocol") WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "customer_ip_security_policies_customer_id_key" ON "customer_ip_security_policies"("customer_id");

-- CreateIndex
CREATE INDEX "customer_ip_access_logs_customer_id_idx" ON "customer_ip_access_logs"("customer_id");
CREATE INDEX "customer_ip_access_logs_source_ip_idx" ON "customer_ip_access_logs"("source_ip");
CREATE INDEX "customer_ip_access_logs_target_protocol_idx" ON "customer_ip_access_logs"("target_protocol");
CREATE INDEX "customer_ip_access_logs_access_decision_idx" ON "customer_ip_access_logs"("access_decision");
CREATE INDEX "customer_ip_access_logs_created_at_idx" ON "customer_ip_access_logs"("created_at");

-- CreateIndex
CREATE INDEX "customer_ip_audit_logs_customer_id_idx" ON "customer_ip_audit_logs"("customer_id");
CREATE INDEX "customer_ip_audit_logs_whitelist_entry_id_idx" ON "customer_ip_audit_logs"("whitelist_entry_id");
CREATE INDEX "customer_ip_audit_logs_created_at_idx" ON "customer_ip_audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "customer_ip_whitelists" ADD CONSTRAINT "customer_ip_whitelists_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ip_security_policies" ADD CONSTRAINT "customer_ip_security_policies_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ip_access_logs" ADD CONSTRAINT "customer_ip_access_logs_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ip_access_logs" ADD CONSTRAINT "customer_ip_access_logs_whitelist_entry_id_fkey" FOREIGN KEY ("whitelist_entry_id") REFERENCES "customer_ip_whitelists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ip_audit_logs" ADD CONSTRAINT "customer_ip_audit_logs_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ip_audit_logs" ADD CONSTRAINT "customer_ip_audit_logs_whitelist_entry_id_fkey" FOREIGN KEY ("whitelist_entry_id") REFERENCES "customer_ip_whitelists"("id") ON DELETE SET NULL ON UPDATE CASCADE;
