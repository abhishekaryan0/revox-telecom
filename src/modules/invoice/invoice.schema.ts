import { z } from "zod";

export const invoiceItemSchema = z.object({
  destination: z.string().min(1, "Destination is required"),
  countryCode: z.string().min(1, "Country code is required"),
  prefix: z.string().optional().nullable(),
  volume: z.coerce.number().int().nonnegative("Volume must be non-negative"),
  segments: z.coerce.number().int().nonnegative().optional().default(1),
  unitRate: z.coerce.number().positive("Unit rate must be positive"),
});

export const createManualInvoiceSchema = z.object({
  customerId: z.string().uuid("Invalid customer ID"),
  invoiceNumber: z.string().min(3).optional(),
  invoiceType: z
    .enum(["TRAFFIC_SETTLEMENT", "PREPAID_TOPUP", "POSTPAID_STATEMENT", "ADJUSTMENT"])
    .default("TRAFFIC_SETTLEMENT"),
  period: z.string().min(1, "Billing period description is required"),
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  dueDate: z.coerce.date(),
  paymentTerms: z.string().default("Net-15"),
  currency: z.string().default("USD"),
  taxRate: z.coerce.number().min(0).max(100).default(0),
  discountAmount: z.coerce.number().min(0).default(0),
  notes: z.string().max(1000).optional().nullable(),
  items: z.array(invoiceItemSchema).min(1, "At least one line item is required"),
});

export const generateTrafficInvoiceSchema = z.object({
  customerId: z.string().uuid("Invalid customer ID"),
  period: z.string().optional(),
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  dueDate: z.coerce.date().optional(),
  paymentTerms: z.string().default("Net-15"),
  notes: z.string().max(1000).optional().nullable(),
});

export const recordInvoicePaymentSchema = z.object({
  amount: z.coerce.number().positive("Payment amount must be greater than zero"),
  paymentMethod: z
    .enum([
      "BANK_WIRE",
      "WALLET_DEDUCTION",
      "CREDIT_CARD",
      "CRYPTO_USDT",
      "MANUAL_SETTLEMENT",
    ])
    .default("BANK_WIRE"),
  transactionReference: z.string().max(100).optional().nullable(),
  paymentDate: z.coerce.date().optional(),
  notes: z.string().max(500).optional().nullable(),
});

export const updateInvoiceStatusSchema = z.object({
  status: z.enum(["DRAFT", "ISSUED", "PAID", "PARTIALLY_PAID", "OVERDUE", "VOID"]),
});

export const listInvoicesQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  status: z
    .enum(["ALL", "DRAFT", "ISSUED", "PAID", "PARTIALLY_PAID", "OVERDUE", "VOID"])
    .default("ALL"),
  customerId: z.string().uuid().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type CreateManualInvoiceInput = z.infer<typeof createManualInvoiceSchema>;
export type GenerateTrafficInvoiceInput = z.infer<typeof generateTrafficInvoiceSchema>;
export type RecordInvoicePaymentInput = z.infer<typeof recordInvoicePaymentSchema>;
export type UpdateInvoiceStatusInput = z.infer<typeof updateInvoiceStatusSchema>;
export type ListInvoicesQueryParams = z.infer<typeof listInvoicesQuerySchema>;
