-- AlterTable
ALTER TABLE "routing_conditions" ADD COLUMN "mcc" VARCHAR(3),
ADD COLUMN "mnc" VARCHAR(3),
ADD COLUMN "match_mode" TEXT,
ADD COLUMN "operator_name" TEXT,
ADD COLUMN "country" VARCHAR(100),
ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Enforce valid numeric-only lengths for MCC (3 digits) and MNC (2 or 3 digits) when present
ALTER TABLE "routing_conditions" ADD CONSTRAINT "routing_conditions_mcc_numeric_chk" CHECK ("mcc" IS NULL OR "mcc" ~ '^[0-9]{3}$');
ALTER TABLE "routing_conditions" ADD CONSTRAINT "routing_conditions_mnc_numeric_chk" CHECK ("mnc" IS NULL OR "mnc" ~ '^[0-9]{2,3}$');

-- CreateIndex
CREATE INDEX "routing_conditions_mcc_mnc_idx" ON "routing_conditions"("mcc", "mnc");

-- CreateIndex
CREATE INDEX "routing_conditions_condition_type_idx" ON "routing_conditions"("condition_type");

-- CreateIndex
CREATE UNIQUE INDEX "routing_conditions_routing_rule_id_condition_type_value_key" ON "routing_conditions"("routing_rule_id", "condition_type", "value");
