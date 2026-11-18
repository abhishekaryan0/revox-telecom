-- CreateEnum
CREATE TYPE "SmppAccountStatus" AS ENUM ('PENDING', 'ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateTable
CREATE TABLE "customer_smpp_accounts" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "account_code" TEXT NOT NULL,
    "system_id" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "password_prefix" TEXT,
    "bind_transmitter_enabled" BOOLEAN NOT NULL DEFAULT true,
    "bind_receiver_enabled" BOOLEAN NOT NULL DEFAULT true,
    "bind_transceiver_enabled" BOOLEAN NOT NULL DEFAULT true,
    "smpp_version" TEXT NOT NULL DEFAULT '3.4',
    "system_type" TEXT,
    "address_ton" INTEGER DEFAULT 0,
    "address_npi" INTEGER DEFAULT 0,
    "address_range" TEXT,
    "max_sessions" INTEGER NOT NULL DEFAULT 1,
    "tps_limit" INTEGER NOT NULL DEFAULT 50,
    "daily_message_limit" BIGINT,
    "account_status" "SmppAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "ip_whitelist_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mo_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mt_enabled" BOOLEAN NOT NULL DEFAULT true,
    "dlr_enabled" BOOLEAN NOT NULL DEFAULT true,
    "route_group_id" TEXT,
    "rate_profile_id" TEXT,
    "last_connected_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "customer_smpp_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_smpp_allowed_ips" (
    "id" TEXT NOT NULL,
    "smpp_account_id" TEXT NOT NULL,
    "ip_address" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_smpp_allowed_ips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_smpp_sender_ids" (
    "id" TEXT NOT NULL,
    "smpp_account_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'APPROVED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_smpp_sender_ids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_smpp_destination_permissions" (
    "id" TEXT NOT NULL,
    "smpp_account_id" TEXT NOT NULL,
    "country_code" TEXT NOT NULL,
    "prefix" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_smpp_destination_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_smpp_sessions" (
    "id" TEXT NOT NULL,
    "smpp_account_id" TEXT NOT NULL,
    "session_identifier" TEXT NOT NULL,
    "remote_ip" TEXT NOT NULL,
    "bind_type" TEXT NOT NULL,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMP(3),
    "session_status" TEXT NOT NULL DEFAULT 'DISCONNECTED',
    "disconnect_reason" TEXT,

    CONSTRAINT "customer_smpp_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_smpp_audit_logs" (
    "id" TEXT NOT NULL,
    "smpp_account_id" TEXT NOT NULL,
    "performed_by" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previous_values" JSONB,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_smpp_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_smpp_usages" (
    "id" TEXT NOT NULL,
    "smpp_account_id" TEXT NOT NULL,
    "total_submitted" INTEGER NOT NULL DEFAULT 0,
    "total_accepted" INTEGER NOT NULL DEFAULT 0,
    "total_rejected" INTEGER NOT NULL DEFAULT 0,
    "total_delivered" INTEGER NOT NULL DEFAULT 0,
    "total_failed" INTEGER NOT NULL DEFAULT 0,
    "usage_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_smpp_usages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_accounts_account_code_key" ON "customer_smpp_accounts"("account_code");

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_accounts_system_id_key" ON "customer_smpp_accounts"("system_id");

-- CreateIndex
CREATE INDEX "customer_smpp_accounts_customer_id_idx" ON "customer_smpp_accounts"("customer_id");

-- CreateIndex
CREATE INDEX "customer_smpp_accounts_system_id_idx" ON "customer_smpp_accounts"("system_id");

-- CreateIndex
CREATE INDEX "customer_smpp_accounts_account_code_idx" ON "customer_smpp_accounts"("account_code");

-- CreateIndex
CREATE INDEX "customer_smpp_accounts_account_status_idx" ON "customer_smpp_accounts"("account_status");

-- CreateIndex
CREATE INDEX "customer_smpp_allowed_ips_smpp_account_id_idx" ON "customer_smpp_allowed_ips"("smpp_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_allowed_ips_smpp_account_id_ip_address_key" ON "customer_smpp_allowed_ips"("smpp_account_id", "ip_address");

-- CreateIndex
CREATE INDEX "customer_smpp_sender_ids_smpp_account_id_idx" ON "customer_smpp_sender_ids"("smpp_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_sender_ids_smpp_account_id_sender_id_key" ON "customer_smpp_sender_ids"("smpp_account_id", "sender_id");

-- CreateIndex
CREATE INDEX "customer_smpp_destination_permissions_smpp_account_id_idx" ON "customer_smpp_destination_permissions"("smpp_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_destination_permissions_smpp_account_id_count_key" ON "customer_smpp_destination_permissions"("smpp_account_id", "country_code");

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_sessions_session_identifier_key" ON "customer_smpp_sessions"("session_identifier");

-- CreateIndex
CREATE INDEX "customer_smpp_sessions_smpp_account_id_idx" ON "customer_smpp_sessions"("smpp_account_id");

-- CreateIndex
CREATE INDEX "customer_smpp_sessions_session_identifier_idx" ON "customer_smpp_sessions"("session_identifier");

-- CreateIndex
CREATE INDEX "customer_smpp_audit_logs_smpp_account_id_idx" ON "customer_smpp_audit_logs"("smpp_account_id");

-- CreateIndex
CREATE INDEX "customer_smpp_audit_logs_action_idx" ON "customer_smpp_audit_logs"("action");

-- CreateIndex
CREATE INDEX "customer_smpp_usages_smpp_account_id_idx" ON "customer_smpp_usages"("smpp_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_smpp_usages_smpp_account_id_usage_date_key" ON "customer_smpp_usages"("smpp_account_id", "usage_date");

-- AddForeignKey
ALTER TABLE "customer_smpp_accounts" ADD CONSTRAINT "customer_smpp_accounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_smpp_allowed_ips" ADD CONSTRAINT "customer_smpp_allowed_ips_smpp_account_id_fkey" FOREIGN KEY ("smpp_account_id") REFERENCES "customer_smpp_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_smpp_sender_ids" ADD CONSTRAINT "customer_smpp_sender_ids_smpp_account_id_fkey" FOREIGN KEY ("smpp_account_id") REFERENCES "customer_smpp_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_smpp_destination_permissions" ADD CONSTRAINT "customer_smpp_destination_permissions_smpp_account_id_fkey" FOREIGN KEY ("smpp_account_id") REFERENCES "customer_smpp_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_smpp_sessions" ADD CONSTRAINT "customer_smpp_sessions_smpp_account_id_fkey" FOREIGN KEY ("smpp_account_id") REFERENCES "customer_smpp_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_smpp_audit_logs" ADD CONSTRAINT "customer_smpp_audit_logs_smpp_account_id_fkey" FOREIGN KEY ("smpp_account_id") REFERENCES "customer_smpp_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_smpp_usages" ADD CONSTRAINT "customer_smpp_usages_smpp_account_id_fkey" FOREIGN KEY ("smpp_account_id") REFERENCES "customer_smpp_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

