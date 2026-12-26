import { prisma } from "../lib/prisma.js";

export interface RecordBillingEventInput {
  idempotencyKey: string;
  customerMessageId: string;
  customerId: string;
  supplierId?: string | null;
  eventType: "CHARGE_CUSTOMER" | "RECORD_SUPPLIER_COST" | "REFUND_CUSTOMER";
  amount: number;
  currency?: string;
  metadata?: Record<string, unknown>;
}

export const billingAccountingService = {
  /**
   * Idempotently record a billing event (prevents duplicate charges/costs on retries).
   */
  async recordEvent(input: RecordBillingEventInput): Promise<{ recorded: boolean; duplicate: boolean }> {
    try {
      await prisma.billingEvent.create({
        data: {
          idempotencyKey: input.idempotencyKey,
          customerMessageId: input.customerMessageId,
          customerId: input.customerId,
          supplierId: input.supplierId || null,
          eventType: input.eventType,
          amount: input.amount,
          currency: input.currency || "USD",
          status: "RECORDED",
          metadata: (input.metadata || {}) as any,
        },
      });
      return { recorded: true, duplicate: false };
    } catch (err: any) {
      if (err?.code === "P2002") {
        return { recorded: false, duplicate: true };
      }
      throw err;
    }
  },
};
