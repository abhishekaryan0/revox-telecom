import { z } from "zod";
import { ApiError } from "../../utils/api-error.js";
import { ParsedListQuery, SortOrder } from "./pagination.types.js";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

export const baseListQuerySchema = z.object({
  page: z.coerce.number().int().min(1, "Page must be >= 1").default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, "Limit must be >= 1")
    .max(MAX_PAGE_SIZE, `Limit cannot exceed ${MAX_PAGE_SIZE}`)
    .default(DEFAULT_PAGE_SIZE),
  search: z.string().trim().max(200).optional(),
  status: z.string().trim().max(50).optional(),
  sortBy: z.string().trim().max(60).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
});

export interface ParsePaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
  allowedSortFields?: string[];
  defaultSortBy?: string;
  defaultSortOrder?: SortOrder;
}

/**
 * Validate and normalize pagination, search, sorting, and date-range query params.
 * Rejects invalid page numbers, out-of-range limits, invalid dates, and non-whitelisted sortBy fields.
 */
export function parseListQuery(
  rawQuery: Record<string, any> | undefined,
  options?: ParsePaginationOptions
): ParsedListQuery {
  const maxLimit = options?.maxLimit ?? MAX_PAGE_SIZE;
  const defaultLimit = options?.defaultLimit ?? DEFAULT_PAGE_SIZE;
  const defaultSortBy = options?.defaultSortBy ?? "createdAt";
  const defaultSortOrder: SortOrder = options?.defaultSortOrder ?? "desc";

  const rawPage = rawQuery?.page !== undefined && rawQuery.page !== "" ? Number(rawQuery.page) : 1;
  const rawLimit = rawQuery?.limit !== undefined && rawQuery.limit !== "" ? Number(rawQuery.limit) : defaultLimit;

  if (!Number.isInteger(rawPage) || rawPage < 1) {
    throw ApiError.badRequest("Invalid 'page' parameter: must be a positive integer");
  }
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > maxLimit) {
    throw ApiError.badRequest(`Invalid 'limit' parameter: must be an integer between 1 and ${maxLimit}`);
  }

  const sortOrderRaw = rawQuery?.sortOrder ? String(rawQuery.sortOrder).toLowerCase() : defaultSortOrder;
  if (sortOrderRaw !== "asc" && sortOrderRaw !== "desc") {
    throw ApiError.badRequest("Invalid 'sortOrder' parameter: must be 'asc' or 'desc'");
  }

  const requestedSortBy = rawQuery?.sortBy ? String(rawQuery.sortBy).trim() : defaultSortBy;
  if (
    options?.allowedSortFields &&
    options.allowedSortFields.length > 0 &&
    !options.allowedSortFields.includes(requestedSortBy)
  ) {
    throw ApiError.badRequest(
      `Unsupported 'sortBy' field '${requestedSortBy}'. Allowed: ${options.allowedSortFields.join(", ")}`
    );
  }

  let startDate: Date | undefined;
  let endDate: Date | undefined;
  if (rawQuery?.startDate && String(rawQuery.startDate).trim()) {
    const parsed = new Date(String(rawQuery.startDate).trim());
    if (Number.isNaN(parsed.getTime())) {
      throw ApiError.badRequest("Invalid 'startDate' parameter");
    }
    startDate = parsed;
  }
  if (rawQuery?.endDate && String(rawQuery.endDate).trim()) {
    const rawEnd = String(rawQuery.endDate).trim();
    const parsed = new Date(rawEnd);
    if (Number.isNaN(parsed.getTime())) {
      throw ApiError.badRequest("Invalid 'endDate' parameter");
    }
    // Include full end day when date-only YYYY-MM-DD is provided
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawEnd)) {
      parsed.setUTCHours(23, 59, 59, 999);
    }
    endDate = parsed;
  }

  const search = rawQuery?.search && String(rawQuery.search).trim() ? String(rawQuery.search).trim() : undefined;
  const status =
    rawQuery?.status && String(rawQuery.status).trim() && String(rawQuery.status).toUpperCase() !== "ALL"
      ? String(rawQuery.status).trim()
      : undefined;

  return {
    page: rawPage,
    limit: rawLimit,
    skip: (rawPage - 1) * rawLimit,
    search,
    status,
    sortBy: requestedSortBy,
    sortOrder: sortOrderRaw as SortOrder,
    startDate,
    endDate,
  };
}
