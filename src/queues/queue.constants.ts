import type { JobsOptions } from "bullmq";

export const QUEUE_NAMES = {
  SMS_INGRESS: "sms-ingress",
  SMS_ROUTING: "sms-routing",
  SUPPLIER_SUBMISSION: "supplier-submission",
  DLR_INGESTION: "dlr-ingestion",
  CUSTOMER_DLR_NOTIFICATION: "customer-dlr-notification",
  SMS_RETRY: "sms-retry",
  RECONCILIATION: "reconciliation",
  BILLING: "billing",
  REPORTING_ANALYTICS: "reporting-analytics",
  DEAD_LETTER: "sms-dlq",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const ALL_QUEUE_NAMES: QueueName[] = Object.values(QUEUE_NAMES);

export interface SmsIngressJobPayload {
  customerMessageId: string;
  messageId: string;
  customerId: string;
  campaignId?: string | null;
  sourceChannel: "HTTP" | "SMPP";
  recipient: string;
  senderId: string;
  content: string;
  smsCount: number;
  messageCategory?: string;
  networkMetadata?: {
    mcc?: string | null;
    mnc?: string | null;
    operatorName?: string | null;
    metadataSource?: string;
    metadataStatus?: string;
  };
  attemptNumber?: number;
  outboxEventId?: string;
}

export interface SmsRoutingJobPayload {
  customerMessageId: string;
  messageId: string;
  customerId: string;
  campaignId?: string | null;
  attemptNumber: number;
  excludeSupplierIds?: string[];
  reason?: string;
}

export interface SupplierSubmissionJobPayload {
  customerMessageId: string;
  messageId: string;
  customerId: string;
  campaignId?: string | null;
  supplierId: string;
  routeId?: string | null;
  attemptNumber: number;
  recipient: string;
  senderId: string;
  content: string;
  smsCount: number;
  costPerSms: number;
}

export interface DlrIngestionJobPayload {
  customerMessageId?: string;
  messageId?: string;
  supplierMessageId?: string;
  supplierId?: string;
  rawStatus: string;
  errorCode?: string | null;
  rawPayload?: Record<string, unknown>;
  receivedAt: string;
}

export interface CustomerDlrNotificationJobPayload {
  outboxId: string;
  customerMessageId: string;
  customerId: string;
  protocol: "HTTP" | "SMPP";
}

export interface SmsRetryJobPayload {
  dlrRetryJobId: string;
  customerMessageId: string;
  customerId: string;
  attemptNumber: number;
}

export interface ReconciliationJobPayload {
  customerMessageId?: string;
  supplierId?: string;
  mode: "UNKNOWN_SUBMISSION" | "STUCK_OUTBOX" | "STUCK_MESSAGES";
}

export interface BillingJobPayload {
  customerMessageId: string;
  customerId: string;
  supplierId?: string | null;
  eventType: "CHARGE_CUSTOMER" | "RECORD_SUPPLIER_COST" | "REFUND_CUSTOMER";
  amount: number;
  currency: string;
  idempotencyKey: string;
  description?: string;
}

export interface ReportingAnalyticsJobPayload {
  campaignId?: string;
  customerId?: string;
  type: "CAMPAIGN_PROGRESS" | "DAILY_AGGREGATE";
}

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 2000,
  },
  removeOnComplete: {
    age: 3600,
    count: 5000,
  },
  removeOnFail: {
    age: 86400 * 7,
    count: 5000,
  },
};
