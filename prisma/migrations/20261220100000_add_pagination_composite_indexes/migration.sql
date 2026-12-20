-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "customer_api_request_logs_customer_id_created_at_idx" ON "customer_api_request_logs"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_api_request_logs_status_code_created_at_idx" ON "customer_api_request_logs"("status_code", "created_at");

-- CreateIndex
CREATE INDEX "customer_messages_customer_id_created_at_idx" ON "customer_messages"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_messages_supplier_id_created_at_idx" ON "customer_messages"("supplier_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_messages_status_created_at_idx" ON "customer_messages"("status", "created_at");

-- CreateIndex
CREATE INDEX "customer_wallet_transactions_customer_id_created_at_idx" ON "customer_wallet_transactions"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_wallet_transactions_type_created_at_idx" ON "customer_wallet_transactions"("type", "created_at");

-- CreateIndex
CREATE INDEX "supplier_attempts_supplier_id_created_at_idx" ON "supplier_attempts"("supplier_id", "created_at");

-- CreateIndex
CREATE INDEX "supplier_attempts_status_created_at_idx" ON "supplier_attempts"("status", "created_at");

