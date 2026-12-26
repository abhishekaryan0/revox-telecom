-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MessageStatus" ADD VALUE 'QUEUED';
ALTER TYPE "MessageStatus" ADD VALUE 'PROCESSING';
ALTER TYPE "MessageStatus" ADD VALUE 'ROUTED';
ALTER TYPE "MessageStatus" ADD VALUE 'SUBMITTING';
ALTER TYPE "MessageStatus" ADD VALUE 'SUBMISSION_UNKNOWN';
ALTER TYPE "MessageStatus" ADD VALUE 'EXPIRED';

-- AlterTable
ALTER TABLE "customer_messages" ADD COLUMN     "campaign_id" TEXT,
ADD COLUMN     "idempotency_key" TEXT,
ADD COLUMN     "next_retry_at" TIMESTAMP(3),
ADD COLUMN     "source_channel" TEXT NOT NULL DEFAULT 'HTTP';

-- CreateTable
CREATE TABLE "bulk_campaigns" (
    "id" TEXT NOT NULL,
    "campaign_code" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "name" TEXT,
    "sender_id" TEXT NOT NULL,
    "message_template" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "total_submitted" INTEGER NOT NULL DEFAULT 0,
    "accepted_count" INTEGER NOT NULL DEFAULT 0,
    "rejected_count" INTEGER NOT NULL DEFAULT 0,
    "queued_count" INTEGER NOT NULL DEFAULT 0,
    "processing_count" INTEGER NOT NULL DEFAULT 0,
    "submitted_count" INTEGER NOT NULL DEFAULT 0,
    "delivered_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DECIMAL(14,6) NOT NULL DEFAULT 0.0,
    "actual_cost" DECIMAL(14,6) NOT NULL DEFAULT 0.0,
    "batch_size" INTEGER NOT NULL DEFAULT 500,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "paused_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bulk_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "queue_outbox_events" (
    "id" TEXT NOT NULL,
    "queue_name" TEXT NOT NULL,
    "job_name" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "aggregate_type" TEXT NOT NULL,
    "aggregate_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 10,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "queue_outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_events" (
    "id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "customer_message_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "supplier_id" TEXT,
    "event_type" TEXT NOT NULL,
    "amount" DECIMAL(12,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_heartbeats" (
    "id" TEXT NOT NULL,
    "worker_name" TEXT NOT NULL,
    "queue_name" TEXT NOT NULL,
    "pid" INTEGER NOT NULL,
    "hostname" TEXT NOT NULL,
    "concurrency" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'ONLINE',
    "processed_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "avg_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "last_heartbeat_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_heartbeats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bulk_campaigns_campaign_code_key" ON "bulk_campaigns"("campaign_code");

-- CreateIndex
CREATE INDEX "bulk_campaigns_customer_id_created_at_idx" ON "bulk_campaigns"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "bulk_campaigns_status_idx" ON "bulk_campaigns"("status");

-- CreateIndex
CREATE UNIQUE INDEX "queue_outbox_events_job_id_key" ON "queue_outbox_events"("job_id");

-- CreateIndex
CREATE INDEX "queue_outbox_events_status_next_attempt_at_idx" ON "queue_outbox_events"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "queue_outbox_events_queue_name_status_idx" ON "queue_outbox_events"("queue_name", "status");

-- CreateIndex
CREATE INDEX "queue_outbox_events_aggregate_id_idx" ON "queue_outbox_events"("aggregate_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_events_idempotency_key_key" ON "billing_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "billing_events_customer_message_id_idx" ON "billing_events"("customer_message_id");

-- CreateIndex
CREATE INDEX "billing_events_customer_id_created_at_idx" ON "billing_events"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "billing_events_event_type_idx" ON "billing_events"("event_type");

-- CreateIndex
CREATE UNIQUE INDEX "worker_heartbeats_worker_name_key" ON "worker_heartbeats"("worker_name");

-- CreateIndex
CREATE INDEX "worker_heartbeats_status_last_heartbeat_at_idx" ON "worker_heartbeats"("status", "last_heartbeat_at");

-- CreateIndex
CREATE UNIQUE INDEX "customer_messages_idempotency_key_key" ON "customer_messages"("idempotency_key");

-- CreateIndex
CREATE INDEX "customer_messages_campaign_id_status_idx" ON "customer_messages"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "customer_messages_next_retry_at_idx" ON "customer_messages"("next_retry_at");

-- AddForeignKey
ALTER TABLE "customer_messages" ADD CONSTRAINT "customer_messages_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "bulk_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_campaigns" ADD CONSTRAINT "bulk_campaigns_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

