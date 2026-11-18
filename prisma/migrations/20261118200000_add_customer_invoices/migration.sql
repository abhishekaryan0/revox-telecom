-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'VOID');

-- CreateEnum
CREATE TYPE "InvoiceType" AS ENUM ('TRAFFIC_SETTLEMENT', 'PREPAID_TOPUP', 'POSTPAID_STATEMENT', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "customer_invoices" (
    "id" TEXT NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "invoice_type" "InvoiceType" NOT NULL DEFAULT 'TRAFFIC_SETTLEMENT',
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "period" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "issue_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "total_messages" INTEGER NOT NULL DEFAULT 0,
    "billable_messages" INTEGER NOT NULL DEFAULT 0,
    "total_segments" INTEGER NOT NULL DEFAULT 0,
    "average_rate" DECIMAL(10,6) NOT NULL DEFAULT 0.0,
    "subtotal" DECIMAL(14,4) NOT NULL DEFAULT 0.0,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0.0,
    "tax_amount" DECIMAL(14,4) NOT NULL DEFAULT 0.0,
    "discount_amount" DECIMAL(14,4) NOT NULL DEFAULT 0.0,
    "total_amount" DECIMAL(14,4) NOT NULL DEFAULT 0.0,
    "paid_amount" DECIMAL(14,4) NOT NULL DEFAULT 0.0,
    "balance_due" DECIMAL(14,4) NOT NULL DEFAULT 0.0,
    "payment_terms" TEXT NOT NULL DEFAULT 'Net-15',
    "bank_details" JSONB,
    "notes" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "customer_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_invoice_items" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "country_code" TEXT NOT NULL,
    "prefix" TEXT,
    "volume" INTEGER NOT NULL DEFAULT 0,
    "segments" INTEGER NOT NULL DEFAULT 0,
    "unit_rate" DECIMAL(10,6) NOT NULL,
    "total_amount" DECIMAL(14,4) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_invoice_payments" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "amount" DECIMAL(14,4) NOT NULL,
    "payment_method" TEXT NOT NULL DEFAULT 'BANK_WIRE',
    "transaction_reference" TEXT,
    "payment_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_invoice_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_invoices_invoice_number_key" ON "customer_invoices"("invoice_number");
CREATE INDEX "customer_invoices_customer_id_idx" ON "customer_invoices"("customer_id");
CREATE INDEX "customer_invoices_status_idx" ON "customer_invoices"("status");
CREATE INDEX "customer_invoices_invoice_number_idx" ON "customer_invoices"("invoice_number");
CREATE INDEX "customer_invoices_issue_date_idx" ON "customer_invoices"("issue_date");
CREATE INDEX "customer_invoices_due_date_idx" ON "customer_invoices"("due_date");

-- CreateIndex
CREATE INDEX "customer_invoice_items_invoice_id_idx" ON "customer_invoice_items"("invoice_id");

-- CreateIndex
CREATE INDEX "customer_invoice_payments_invoice_id_idx" ON "customer_invoice_payments"("invoice_id");

-- AddForeignKey
ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_invoice_items" ADD CONSTRAINT "customer_invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "customer_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_invoice_payments" ADD CONSTRAINT "customer_invoice_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "customer_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
