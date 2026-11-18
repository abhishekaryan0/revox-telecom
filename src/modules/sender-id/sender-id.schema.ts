import { z } from "zod";

export const SenderTypeEnum = z.enum(["ALPHANUMERIC", "NUMERIC", "OTHER"]);
export const MessageCategoryEnum = z.enum(["OTP", "TRANSACTIONAL", "PROMOTIONAL", "SERVICE", "OTHER"]);
export const ApprovalStatusEnum = z.enum(["PENDING", "APPROVED", "REJECTED", "SUSPENDED", "TEST_ONLY"]);
export const OperationalStatusEnum = z.enum(["ACTIVE", "INACTIVE", "SUSPENDED", "ARCHIVED"]);
export const AssignmentStatusEnum = z.enum(["ACTIVE", "SUSPENDED", "REVOKED"]);
export const SupplierCompatibilityStatusEnum = z.enum(["VERIFIED", "RESTRICTED", "TESTING_REQUIRED", "NOT_SUPPORTED"]);
export const SelectionStrategyEnum = z.enum(["FIXED", "ROUND_ROBIN", "WEIGHTED", "LEAST_USED", "MANUAL"]);
export const PolicyStatusEnum = z.enum(["ACTIVE", "DISABLED"]);

// Create Sender ID Schema
export const createSenderIdSchema = z.object({
  senderId: z
    .string()
    .min(3, "Sender ID must be at least 3 characters")
    .max(16, "Sender ID cannot exceed 16 characters for telecommunication compliance")
    .transform((val) => val.trim().toUpperCase()),
  displayName: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  senderType: SenderTypeEnum.default("ALPHANUMERIC"),
  countryCode: z.string().optional().nullable(),
  messageCategory: MessageCategoryEnum.default("OTHER"),
  approvalStatus: ApprovalStatusEnum.default("PENDING"),
  operationalStatus: OperationalStatusEnum.default("ACTIVE"),
  isTest: z.boolean().default(false),
  isProductionEligible: z.boolean().default(false),
  registrationReference: z.string().optional().nullable(),
  approvalDate: z.string().datetime().optional().nullable(),
  expiryDate: z.string().datetime().optional().nullable(),
  internalNotes: z.string().optional().nullable(),
  // Initial optional assignments
  customerId: z.string().uuid().optional().nullable(),
  groupId: z.string().uuid().optional().nullable(),
  supplierCompatibility: z
    .object({
      supplierId: z.string().uuid(),
      countryCode: z.string().optional().nullable(),
      compatibilityStatus: SupplierCompatibilityStatusEnum.default("VERIFIED"),
      supplierReference: z.string().optional().nullable(),
      notes: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
});

// Update Sender ID Schema
export const updateSenderIdSchema = z.object({
  displayName: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  senderType: SenderTypeEnum.optional(),
  countryCode: z.string().optional().nullable(),
  messageCategory: MessageCategoryEnum.optional(),
  approvalStatus: ApprovalStatusEnum.optional(),
  operationalStatus: OperationalStatusEnum.optional(),
  isTest: z.boolean().optional(),
  isProductionEligible: z.boolean().optional(),
  registrationReference: z.string().optional().nullable(),
  approvalDate: z.string().datetime().optional().nullable(),
  expiryDate: z.string().datetime().optional().nullable(),
  internalNotes: z.string().optional().nullable(),
});

// Update Status Schema
export const updateSenderStatusSchema = z.object({
  operationalStatus: OperationalStatusEnum.optional(),
  approvalStatus: ApprovalStatusEnum.optional(),
  isProductionEligible: z.boolean().optional(),
  reason: z.string().optional(),
});

// Query Sender IDs Schema
export const querySenderIdsSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  countryCode: z.string().optional(),
  messageCategory: MessageCategoryEnum.optional(),
  approvalStatus: ApprovalStatusEnum.optional(),
  operationalStatus: OperationalStatusEnum.optional(),
  customerId: z.string().uuid().optional(),
  groupId: z.string().uuid().optional(),
  isProductionEligible: z.coerce.boolean().optional(),
  isTest: z.coerce.boolean().optional(),
});

// Customer Assignment Schema
export const assignCustomerSchema = z.object({
  customerId: z.string().uuid("Invalid customer ID"),
  assignmentStatus: AssignmentStatusEnum.default("ACTIVE"),
});

// Group Schemas
export const createGroupSchema = z.object({
  name: z.string().min(2, "Group name must be at least 2 characters"),
  description: z.string().optional().nullable(),
  countryCode: z.string().optional().nullable(),
  messageCategory: MessageCategoryEnum.optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  initialSenderIdIds: z.array(z.string().uuid()).optional(),
});

export const updateGroupSchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().optional().nullable(),
  countryCode: z.string().optional().nullable(),
  messageCategory: MessageCategoryEnum.optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

export const addGroupMemberSchema = z.object({
  senderIdId: z.string().uuid("Invalid sender ID"),
});

// Selection Policy Schemas
export const createPolicySchema = z.object({
  name: z.string().min(2, "Policy name must be at least 2 characters"),
  description: z.string().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  groupId: z.string().uuid().optional().nullable(),
  messageCategory: MessageCategoryEnum.optional().nullable(),
  countryCode: z.string().optional().nullable(),
  selectionStrategy: SelectionStrategyEnum.default("ROUND_ROBIN"),
  status: PolicyStatusEnum.default("ACTIVE"),
  members: z.array(
    z.object({
      senderIdId: z.string().uuid(),
      weight: z.number().int().min(1).max(1000).default(100),
      priority: z.number().int().min(1).max(100).default(1),
      enabled: z.boolean().default(true),
    })
  ),
});

export const updatePolicySchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  groupId: z.string().uuid().optional().nullable(),
  messageCategory: MessageCategoryEnum.optional().nullable(),
  countryCode: z.string().optional().nullable(),
  selectionStrategy: SelectionStrategyEnum.optional(),
  status: PolicyStatusEnum.optional(),
  members: z
    .array(
      z.object({
        senderIdId: z.string().uuid(),
        weight: z.number().int().min(1).max(1000).default(100),
        priority: z.number().int().min(1).max(100).default(1),
        enabled: z.boolean().default(true),
      })
    )
    .optional(),
});

export const previewPolicySchema = z.object({
  iterations: z.number().int().min(1).max(50).default(10),
  destinationNumber: z.string().optional(),
});
