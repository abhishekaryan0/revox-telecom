export type SortOrder = "asc" | "desc";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalRecords: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ParsedListQuery {
  page: number;
  limit: number;
  skip: number;
  search?: string;
  status?: string;
  sortBy: string;
  sortOrder: SortOrder;
  startDate?: Date;
  endDate?: Date;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
  filters?: Record<string, unknown>;
  stats?: Record<string, unknown>;
}
