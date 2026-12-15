-- CreateEnum
CREATE TYPE "RetryEnrollmentStatus" AS ENUM ('DISABLED', 'ENABLED', 'SUSPENDED', 'PENDING_CONFIGURATION');

-- AlterTable
ALTER TABLE "customer_messages" ADD COLUMN     "current_attempt" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "delivered_at" TIMESTAMP(3),
ADD COLUMN     "final_dlr_sent_at" TIMESTAMP(3),
ADD COLUMN     "intelligent_retry_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "logical_status" TEXT,
ADD COLUMN     "max_attempts" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "mobile_country_id" TEXT,
ADD COLUMN     "mobile_network_id" TEXT,
ADD COLUMN     "retry_deadline" TIMESTAMP(3),
ADD COLUMN     "retry_supplier_cost" DECIMAL(10,6) NOT NULL DEFAULT 0.0,
ADD COLUMN     "total_supplier_cost" DECIMAL(10,6) NOT NULL DEFAULT 0.0;

-- AlterTable
ALTER TABLE "supplier_attempts" ADD COLUMN     "acknowledged_at" TIMESTAMP(3),
ADD COLUMN     "delivered_at" TIMESTAMP(3),
ADD COLUMN     "delivery_status" TEXT,
ADD COLUMN     "failed_at" TIMESTAMP(3),
ADD COLUMN     "failure_category" TEXT,
ADD COLUMN     "is_final" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_retryable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "normalized_error_code" TEXT,
ADD COLUMN     "provider_error_code" TEXT,
ADD COLUMN     "raw_provider_status" TEXT,
ADD COLUMN     "submission_status" TEXT;

-- CreateTable
CREATE TABLE "customer_retry_enrollments" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "status" "RetryEnrollmentStatus" NOT NULL DEFAULT 'DISABLED',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "assigned_default_policy_id" TEXT,
    "allow_global_fallback" BOOLEAN NOT NULL DEFAULT false,
    "enabled_at" TIMESTAMP(3),
    "disabled_at" TIMESTAMP(3),
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_retry_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "global_dlr_policies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "target_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 75.0,
    "minimum_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 70.0,
    "warning_threshold" DECIMAL(5,2) NOT NULL DEFAULT 72.0,
    "critical_threshold" DECIMAL(5,2) NOT NULL DEFAULT 65.0,
    "measurement_window_hours" INTEGER NOT NULL DEFAULT 24,
    "minimum_sample_size" INTEGER NOT NULL DEFAULT 100,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "max_alternative_suppliers" INTEGER NOT NULL DEFAULT 2,
    "retry_delay_seconds" INTEGER NOT NULL DEFAULT 30,
    "backoff_strategy" TEXT NOT NULL DEFAULT 'EXPONENTIAL',
    "message_validity_seconds" INTEGER NOT NULL DEFAULT 1800,
    "retry_temporary_failures" BOOLEAN NOT NULL DEFAULT true,
    "retry_permanent_failures" BOOLEAN NOT NULL DEFAULT false,
    "same_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT false,
    "alternative_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "dlr_notification_mode" TEXT NOT NULL DEFAULT 'FINAL_ONLY',
    "max_supplier_cost_per_message" DECIMAL(10,6),
    "route_quality_weights" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "global_dlr_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_dlr_policies" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "policy_name" TEXT NOT NULL DEFAULT 'Customer Default Policy',
    "target_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 75.0,
    "minimum_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 70.0,
    "warning_threshold" DECIMAL(5,2) NOT NULL DEFAULT 72.0,
    "critical_threshold" DECIMAL(5,2) NOT NULL DEFAULT 65.0,
    "measurement_window_hours" INTEGER NOT NULL DEFAULT 24,
    "minimum_sample_size" INTEGER NOT NULL DEFAULT 100,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "max_alternative_suppliers" INTEGER NOT NULL DEFAULT 2,
    "retry_delay_seconds" INTEGER NOT NULL DEFAULT 30,
    "backoff_strategy" TEXT NOT NULL DEFAULT 'EXPONENTIAL',
    "message_validity_seconds" INTEGER NOT NULL DEFAULT 1800,
    "retry_temporary_failures" BOOLEAN NOT NULL DEFAULT true,
    "retry_permanent_failures" BOOLEAN NOT NULL DEFAULT false,
    "same_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT false,
    "alternative_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "dlr_notification_mode" TEXT NOT NULL DEFAULT 'FINAL_ONLY',
    "max_supplier_cost_per_message" DECIMAL(10,6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_dlr_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country_dlr_policies" (
    "id" TEXT NOT NULL,
    "mobile_country_id" TEXT NOT NULL,
    "target_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 75.0,
    "minimum_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 70.0,
    "warning_threshold" DECIMAL(5,2) NOT NULL DEFAULT 72.0,
    "critical_threshold" DECIMAL(5,2) NOT NULL DEFAULT 65.0,
    "measurement_window_hours" INTEGER NOT NULL DEFAULT 24,
    "minimum_sample_size" INTEGER NOT NULL DEFAULT 100,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "max_alternative_suppliers" INTEGER NOT NULL DEFAULT 2,
    "retry_delay_seconds" INTEGER NOT NULL DEFAULT 30,
    "backoff_strategy" TEXT NOT NULL DEFAULT 'EXPONENTIAL',
    "message_validity_seconds" INTEGER NOT NULL DEFAULT 1800,
    "auto_route_management" BOOLEAN NOT NULL DEFAULT true,
    "retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "country_dlr_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_country_dlr_policies" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "mobile_country_id" TEXT NOT NULL,
    "target_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 75.0,
    "minimum_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 70.0,
    "warning_threshold" DECIMAL(5,2) NOT NULL DEFAULT 72.0,
    "critical_threshold" DECIMAL(5,2) NOT NULL DEFAULT 65.0,
    "measurement_window_hours" INTEGER NOT NULL DEFAULT 24,
    "minimum_sample_size" INTEGER NOT NULL DEFAULT 100,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "max_alternative_suppliers" INTEGER NOT NULL DEFAULT 2,
    "retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "retry_temporary_failures" BOOLEAN NOT NULL DEFAULT true,
    "retry_permanent_failures" BOOLEAN NOT NULL DEFAULT false,
    "same_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT false,
    "alternative_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "retry_delay_seconds" INTEGER NOT NULL DEFAULT 30,
    "backoff_strategy" TEXT NOT NULL DEFAULT 'EXPONENTIAL',
    "message_validity_seconds" INTEGER NOT NULL DEFAULT 1800,
    "max_supplier_cost_per_message" DECIMAL(10,6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_country_dlr_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_operator_dlr_policies" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "mobile_country_id" TEXT NOT NULL,
    "mobile_network_id" TEXT NOT NULL,
    "target_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 75.0,
    "minimum_dlr_percentage" DECIMAL(5,2) NOT NULL DEFAULT 70.0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "max_alternative_suppliers" INTEGER NOT NULL DEFAULT 2,
    "retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "retry_temporary_failures" BOOLEAN NOT NULL DEFAULT true,
    "retry_permanent_failures" BOOLEAN NOT NULL DEFAULT false,
    "same_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT false,
    "alternative_supplier_retry_enabled" BOOLEAN NOT NULL DEFAULT true,
    "retry_delay_seconds" INTEGER NOT NULL DEFAULT 30,
    "backoff_strategy" TEXT NOT NULL DEFAULT 'EXPONENTIAL',
    "message_validity_seconds" INTEGER NOT NULL DEFAULT 1800,
    "max_supplier_cost_per_message" DECIMAL(10,6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_operator_dlr_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_dlr_events" (
    "id" TEXT NOT NULL,
    "customer_message_id" TEXT NOT NULL,
    "attempt_id" TEXT,
    "supplier_id" TEXT,
    "supplier_message_id" TEXT,
    "raw_payload" JSONB NOT NULL,
    "raw_status" TEXT NOT NULL,
    "raw_error_code" TEXT,
    "normalized_status" TEXT NOT NULL,
    "failure_category" TEXT,
    "is_final" BOOLEAN NOT NULL DEFAULT false,
    "is_retryable" BOOLEAN NOT NULL DEFAULT false,
    "is_late" BOOLEAN NOT NULL DEFAULT false,
    "event_timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deduplication_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_dlr_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dlr_retry_jobs" (
    "id" TEXT NOT NULL,
    "customer_message_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "failed_attempt_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "next_run_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_job_retries" INTEGER NOT NULL DEFAULT 3,
    "locked_at" TIMESTAMP(3),
    "locked_by" TEXT,
    "last_error" TEXT,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dlr_retry_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dlr_notification_outbox" (
    "id" TEXT NOT NULL,
    "customer_message_id" TEXT NOT NULL,
    "notification_key" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "protocol" TEXT NOT NULL DEFAULT 'SMPP',
    "notification_status" TEXT NOT NULL DEFAULT 'PENDING',
    "dlr_status" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "next_retry_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),
    "acknowledged_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dlr_notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_retry_enrollments_customer_id_key" ON "customer_retry_enrollments"("customer_id");

-- CreateIndex
CREATE INDEX "customer_retry_enrollments_enabled_idx" ON "customer_retry_enrollments"("enabled");

-- CreateIndex
CREATE INDEX "customer_retry_enrollments_status_idx" ON "customer_retry_enrollments"("status");

-- CreateIndex
CREATE UNIQUE INDEX "global_dlr_policies_name_key" ON "global_dlr_policies"("name");

-- CreateIndex
CREATE UNIQUE INDEX "customer_dlr_policies_customer_id_key" ON "customer_dlr_policies"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "country_dlr_policies_mobile_country_id_key" ON "country_dlr_policies"("mobile_country_id");

-- CreateIndex
CREATE INDEX "customer_country_dlr_policies_customer_id_idx" ON "customer_country_dlr_policies"("customer_id");

-- CreateIndex
CREATE INDEX "customer_country_dlr_policies_mobile_country_id_idx" ON "customer_country_dlr_policies"("mobile_country_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_country_dlr_policies_customer_id_mobile_country_id_key" ON "customer_country_dlr_policies"("customer_id", "mobile_country_id");

-- CreateIndex
CREATE INDEX "customer_operator_dlr_policies_customer_id_idx" ON "customer_operator_dlr_policies"("customer_id");

-- CreateIndex
CREATE INDEX "customer_operator_dlr_policies_mobile_network_id_idx" ON "customer_operator_dlr_policies"("mobile_network_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_operator_dlr_policies_customer_id_mobile_network_i_key" ON "customer_operator_dlr_policies"("customer_id", "mobile_network_id");

-- CreateIndex
CREATE UNIQUE INDEX "sms_dlr_events_deduplication_key_key" ON "sms_dlr_events"("deduplication_key");

-- CreateIndex
CREATE INDEX "sms_dlr_events_customer_message_id_idx" ON "sms_dlr_events"("customer_message_id");

-- CreateIndex
CREATE INDEX "sms_dlr_events_supplier_message_id_idx" ON "sms_dlr_events"("supplier_message_id");

-- CreateIndex
CREATE INDEX "dlr_retry_jobs_status_next_run_at_idx" ON "dlr_retry_jobs"("status", "next_run_at");

-- CreateIndex
CREATE INDEX "dlr_retry_jobs_customer_id_idx" ON "dlr_retry_jobs"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "dlr_retry_jobs_customer_message_id_attempt_number_key" ON "dlr_retry_jobs"("customer_message_id", "attempt_number");

-- CreateIndex
CREATE UNIQUE INDEX "dlr_notification_outbox_notification_key_key" ON "dlr_notification_outbox"("notification_key");

-- CreateIndex
CREATE INDEX "dlr_notification_outbox_notification_status_next_retry_at_idx" ON "dlr_notification_outbox"("notification_status", "next_retry_at");

-- CreateIndex
CREATE INDEX "dlr_notification_outbox_customer_id_idx" ON "dlr_notification_outbox"("customer_id");

-- AddForeignKey
ALTER TABLE "customer_retry_enrollments" ADD CONSTRAINT "customer_retry_enrollments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_dlr_policies" ADD CONSTRAINT "customer_dlr_policies_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_dlr_policies" ADD CONSTRAINT "country_dlr_policies_mobile_country_id_fkey" FOREIGN KEY ("mobile_country_id") REFERENCES "mobile_countries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_country_dlr_policies" ADD CONSTRAINT "customer_country_dlr_policies_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_country_dlr_policies" ADD CONSTRAINT "customer_country_dlr_policies_mobile_country_id_fkey" FOREIGN KEY ("mobile_country_id") REFERENCES "mobile_countries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_operator_dlr_policies" ADD CONSTRAINT "customer_operator_dlr_policies_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_operator_dlr_policies" ADD CONSTRAINT "customer_operator_dlr_policies_mobile_country_id_fkey" FOREIGN KEY ("mobile_country_id") REFERENCES "mobile_countries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_operator_dlr_policies" ADD CONSTRAINT "customer_operator_dlr_policies_mobile_network_id_fkey" FOREIGN KEY ("mobile_network_id") REFERENCES "mobile_networks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_dlr_events" ADD CONSTRAINT "sms_dlr_events_customer_message_id_fkey" FOREIGN KEY ("customer_message_id") REFERENCES "customer_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dlr_retry_jobs" ADD CONSTRAINT "dlr_retry_jobs_customer_message_id_fkey" FOREIGN KEY ("customer_message_id") REFERENCES "customer_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dlr_notification_outbox" ADD CONSTRAINT "dlr_notification_outbox_customer_message_id_fkey" FOREIGN KEY ("customer_message_id") REFERENCES "customer_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

