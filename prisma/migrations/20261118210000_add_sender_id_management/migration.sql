-- CreateEnum
CREATE TYPE "SenderType" AS ENUM ('ALPHANUMERIC', 'NUMERIC', 'OTHER');

-- CreateEnum
CREATE TYPE "SenderMessageCategory" AS ENUM ('OTP', 'TRANSACTIONAL', 'PROMOTIONAL', 'SERVICE', 'OTHER');

-- CreateEnum
CREATE TYPE "SenderApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'TEST_ONLY');

-- CreateEnum
CREATE TYPE "SenderOperationalStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SenderAssignmentStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "SenderSupplierCompatibilityStatus" AS ENUM ('VERIFIED', 'RESTRICTED', 'TESTING_REQUIRED', 'NOT_SUPPORTED');

-- CreateEnum
CREATE TYPE "SenderGroupStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "SenderSelectionStrategy" AS ENUM ('FIXED', 'ROUND_ROBIN', 'WEIGHTED', 'LEAST_USED', 'MANUAL');

-- CreateEnum
CREATE TYPE "SenderPolicyStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- AlterTable CustomerMessage
ALTER TABLE "customer_messages" ADD COLUMN "original_sender_id" TEXT;
ALTER TABLE "customer_messages" ADD COLUMN "selected_sender_id" TEXT;
ALTER TABLE "customer_messages" ADD COLUMN "sender_id_record_id" TEXT;

-- CreateTable
CREATE TABLE "sender_ids" (
    "id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "display_name" TEXT,
    "description" TEXT,
    "sender_type" "SenderType" NOT NULL DEFAULT 'ALPHANUMERIC',
    "country_code" TEXT,
    "message_category" "SenderMessageCategory" NOT NULL DEFAULT 'OTHER',
    "approval_status" "SenderApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "operational_status" "SenderOperationalStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "is_production_eligible" BOOLEAN NOT NULL DEFAULT false,
    "registration_reference" TEXT,
    "approval_date" TIMESTAMP(3),
    "expiry_date" TIMESTAMP(3),
    "internal_notes" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sender_ids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_customer_assignments" (
    "id" TEXT NOT NULL,
    "sender_id_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "assignment_status" "SenderAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_id_customer_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_supplier_compatibilities" (
    "id" TEXT NOT NULL,
    "sender_id_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "country_code" TEXT,
    "message_category" "SenderMessageCategory",
    "compatibility_status" "SenderSupplierCompatibilityStatus" NOT NULL DEFAULT 'VERIFIED',
    "supplier_reference" TEXT,
    "verified_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_id_supplier_compatibilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_groups" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "country_code" TEXT,
    "message_category" "SenderMessageCategory",
    "customer_id" TEXT,
    "status" "SenderGroupStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_id_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_group_members" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "sender_id_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sender_id_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_selection_policies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "customer_id" TEXT,
    "group_id" TEXT,
    "message_category" "SenderMessageCategory",
    "country_code" TEXT,
    "selection_strategy" "SenderSelectionStrategy" NOT NULL DEFAULT 'ROUND_ROBIN',
    "status" "SenderPolicyStatus" NOT NULL DEFAULT 'ACTIVE',
    "last_index" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_id_selection_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_policy_members" (
    "id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "sender_id_id" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 100,
    "priority" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_id_policy_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_usages" (
    "id" TEXT NOT NULL,
    "sender_id_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "supplier_id" TEXT,
    "usage_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_count" INTEGER NOT NULL DEFAULT 0,
    "accepted_count" INTEGER NOT NULL DEFAULT 0,
    "delivered_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_id_usages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_id_audit_logs" (
    "id" TEXT NOT NULL,
    "sender_id_id" TEXT,
    "performed_by" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previous_values" JSONB,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sender_id_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndexes
CREATE INDEX "sender_ids_sender_id_idx" ON "sender_ids"("sender_id");
CREATE INDEX "sender_ids_approval_status_idx" ON "sender_ids"("approval_status");
CREATE INDEX "sender_ids_operational_status_idx" ON "sender_ids"("operational_status");
CREATE INDEX "sender_ids_is_test_idx" ON "sender_ids"("is_test");
CREATE INDEX "sender_ids_is_production_eligible_idx" ON "sender_ids"("is_production_eligible");
CREATE INDEX "sender_ids_country_code_idx" ON "sender_ids"("country_code");

CREATE UNIQUE INDEX "sender_id_customer_assignments_sender_id_id_customer_id_key" ON "sender_id_customer_assignments"("sender_id_id", "customer_id");
CREATE INDEX "sender_id_customer_assignments_customer_id_idx" ON "sender_id_customer_assignments"("customer_id");
CREATE INDEX "sender_id_customer_assignments_assignment_status_idx" ON "sender_id_customer_assignments"("assignment_status");

CREATE UNIQUE INDEX "sender_id_supplier_comp_unique" ON "sender_id_supplier_compatibilities"("sender_id_id", "supplier_id", "country_code");
CREATE INDEX "sender_id_supplier_compatibilities_supplier_id_idx" ON "sender_id_supplier_compatibilities"("supplier_id");
CREATE INDEX "sender_id_supplier_compatibilities_compat_status_idx" ON "sender_id_supplier_compatibilities"("compatibility_status");

CREATE INDEX "sender_id_groups_status_idx" ON "sender_id_groups"("status");
CREATE INDEX "sender_id_groups_customer_id_idx" ON "sender_id_groups"("customer_id");

CREATE UNIQUE INDEX "sender_id_group_members_group_id_sender_id_id_key" ON "sender_id_group_members"("group_id", "sender_id_id");
CREATE INDEX "sender_id_group_members_sender_id_id_idx" ON "sender_id_group_members"("sender_id_id");

CREATE INDEX "sender_id_selection_policies_customer_id_idx" ON "sender_id_selection_policies"("customer_id");
CREATE INDEX "sender_id_selection_policies_status_idx" ON "sender_id_selection_policies"("status");

CREATE UNIQUE INDEX "sender_id_policy_members_policy_id_sender_id_id_key" ON "sender_id_policy_members"("policy_id", "sender_id_id");
CREATE INDEX "sender_id_policy_members_sender_id_id_idx" ON "sender_id_policy_members"("sender_id_id");

CREATE INDEX "sender_id_usages_sender_id_id_idx" ON "sender_id_usages"("sender_id_id");
CREATE INDEX "sender_id_usages_customer_id_idx" ON "sender_id_usages"("customer_id");
CREATE INDEX "sender_id_usages_usage_date_idx" ON "sender_id_usages"("usage_date");

CREATE INDEX "sender_id_audit_logs_sender_id_id_idx" ON "sender_id_audit_logs"("sender_id_id");
CREATE INDEX "sender_id_audit_logs_created_at_idx" ON "sender_id_audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "sender_id_customer_assignments" ADD CONSTRAINT "sender_id_customer_assignments_sender_id_id_fkey" FOREIGN KEY ("sender_id_id") REFERENCES "sender_ids"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_id_customer_assignments" ADD CONSTRAINT "sender_id_customer_assignments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sender_id_supplier_compatibilities" ADD CONSTRAINT "sender_id_supplier_compatibilities_sender_id_id_fkey" FOREIGN KEY ("sender_id_id") REFERENCES "sender_ids"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_id_supplier_compatibilities" ADD CONSTRAINT "sender_id_supplier_compatibilities_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sender_id_groups" ADD CONSTRAINT "sender_id_groups_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sender_id_group_members" ADD CONSTRAINT "sender_id_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "sender_id_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_id_group_members" ADD CONSTRAINT "sender_id_group_members_sender_id_id_fkey" FOREIGN KEY ("sender_id_id") REFERENCES "sender_ids"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sender_id_selection_policies" ADD CONSTRAINT "sender_id_selection_policies_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_id_selection_policies" ADD CONSTRAINT "sender_id_selection_policies_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "sender_id_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sender_id_policy_members" ADD CONSTRAINT "sender_id_policy_members_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "sender_id_selection_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_id_policy_members" ADD CONSTRAINT "sender_id_policy_members_sender_id_id_fkey" FOREIGN KEY ("sender_id_id") REFERENCES "sender_ids"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sender_id_usages" ADD CONSTRAINT "sender_id_usages_sender_id_id_fkey" FOREIGN KEY ("sender_id_id") REFERENCES "sender_ids"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sender_id_usages" ADD CONSTRAINT "sender_id_usages_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sender_id_usages" ADD CONSTRAINT "sender_id_usages_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sender_id_audit_logs" ADD CONSTRAINT "sender_id_audit_logs_sender_id_id_fkey" FOREIGN KEY ("sender_id_id") REFERENCES "sender_ids"("id") ON DELETE SET NULL ON UPDATE CASCADE;
