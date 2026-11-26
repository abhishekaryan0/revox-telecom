-- AlterTable: mobile_countries
ALTER TABLE "mobile_countries" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "is_shared" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "mobile_countries_active_idx" ON "mobile_countries"("active");

-- AlterTable: mobile_networks
ALTER TABLE "mobile_networks" DROP CONSTRAINT IF EXISTS "mobile_networks_mobile_country_id_fkey";
ALTER TABLE "mobile_networks" ALTER COLUMN "mobile_country_id" DROP NOT NULL;
ALTER TABLE "mobile_networks" ALTER COLUMN "mcc" TYPE VARCHAR(3);
ALTER TABLE "mobile_networks" ALTER COLUMN "mnc" TYPE VARCHAR(3);

ALTER TABLE "mobile_networks" ADD COLUMN IF NOT EXISTS "brand_name" TEXT,
ADD COLUMN IF NOT EXISTS "network_type" TEXT NOT NULL DEFAULT 'MOBILE',
ADD COLUMN IF NOT EXISTS "assignment_status" TEXT NOT NULL DEFAULT 'ASSIGNED',
ADD COLUMN IF NOT EXISTS "assignment_key" TEXT,
ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "source_name" TEXT NOT NULL DEFAULT 'ITU-T E.212',
ADD COLUMN IF NOT EXISTS "source_reference" TEXT,
ADD COLUMN IF NOT EXISTS "source_publication_date" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "last_verified_at" TIMESTAMP(3);

-- Backfill assignment_key for existing rows cleanly
UPDATE "mobile_networks"
SET "assignment_key" = "mcc" || ':' || "mnc" || ':' || "assignment_status"
WHERE "assignment_key" IS NULL;

DROP INDEX IF EXISTS "mobile_networks_mcc_mnc_key";
CREATE UNIQUE INDEX IF NOT EXISTS "mobile_networks_assignment_key_key" ON "mobile_networks"("assignment_key");
CREATE INDEX IF NOT EXISTS "mobile_networks_mnc_idx" ON "mobile_networks"("mnc");
CREATE INDEX IF NOT EXISTS "mobile_networks_mcc_mnc_idx" ON "mobile_networks"("mcc", "mnc");
CREATE INDEX IF NOT EXISTS "mobile_networks_operator_name_idx" ON "mobile_networks"("operator_name");
CREATE INDEX IF NOT EXISTS "mobile_networks_is_active_idx" ON "mobile_networks"("is_active");
CREATE INDEX IF NOT EXISTS "mobile_networks_assignment_status_idx" ON "mobile_networks"("assignment_status");

ALTER TABLE "mobile_networks" ADD CONSTRAINT "mobile_networks_mobile_country_id_fkey"
  FOREIGN KEY ("mobile_country_id") REFERENCES "mobile_countries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: operator_master_sync_logs
CREATE TABLE IF NOT EXISTS "operator_master_sync_logs" (
    "id" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "source_reference" TEXT,
    "source_version" TEXT,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "total_processed" INTEGER NOT NULL DEFAULT 0,
    "added_count" INTEGER NOT NULL DEFAULT 0,
    "updated_count" INTEGER NOT NULL DEFAULT 0,
    "reclaimed_count" INTEGER NOT NULL DEFAULT 0,
    "unchanged_count" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "errors_json" JSONB,
    "summary_json" JSONB,
    "performed_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "operator_master_sync_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "operator_master_sync_logs_status_idx" ON "operator_master_sync_logs"("status");
CREATE INDEX IF NOT EXISTS "operator_master_sync_logs_created_at_idx" ON "operator_master_sync_logs"("created_at");

-- AlterTable: routing_conditions
ALTER TABLE "routing_conditions" ADD COLUMN IF NOT EXISTS "mobile_network_id" TEXT,
ADD COLUMN IF NOT EXISTS "mobile_country_id" TEXT,
ADD COLUMN IF NOT EXISTS "mcc_snapshot" VARCHAR(3),
ADD COLUMN IF NOT EXISTS "mnc_snapshot" VARCHAR(3),
ADD COLUMN IF NOT EXISTS "operator_name_snapshot" TEXT;

CREATE INDEX IF NOT EXISTS "routing_conditions_mobile_network_id_idx" ON "routing_conditions"("mobile_network_id");
CREATE INDEX IF NOT EXISTS "routing_conditions_mobile_country_id_idx" ON "routing_conditions"("mobile_country_id");

ALTER TABLE "routing_conditions" ADD CONSTRAINT "routing_conditions_mobile_network_id_fkey"
  FOREIGN KEY ("mobile_network_id") REFERENCES "mobile_networks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "routing_conditions" ADD CONSTRAINT "routing_conditions_mobile_country_id_fkey"
  FOREIGN KEY ("mobile_country_id") REFERENCES "mobile_countries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
