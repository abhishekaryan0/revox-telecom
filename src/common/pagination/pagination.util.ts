import { PaginationMeta, SortOrder } from "./pagination.types.js";

export function buildPaginationMeta(page: number, limit: number, totalRecords: number): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(totalRecords / limit));
  return {
    page,
    limit,
    total: totalRecords,
    totalRecords,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function buildDateRangeWhere(
  startDate?: Date,
  endDate?: Date
): { gte?: Date; lte?: Date } | undefined {
  if (!startDate && !endDate) return undefined;
  return {
    ...(startDate ? { gte: startDate } : {}),
    ...(endDate ? { lte: endDate } : {}),
  };
}

export function buildOrderBy(
  sortBy: string,
  sortOrder: SortOrder,
  fieldMap?: Record<string, Record<string, any> | string>
): Record<string, any> {
  if (fieldMap && fieldMap[sortBy]) {
    const mapped = fieldMap[sortBy];
    if (typeof mapped === "string") {
      return { [mapped]: sortOrder };
    }
    return mapped;
  }
  return { [sortBy]: sortOrder };
}
