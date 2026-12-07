import type { Request } from 'express';

export interface PaginationParams {
  page: number;
  pageSize: number;
  from: number;
  to: number;
}

export function getPagination(req: Request, maxPageSize = 100): PaginationParams {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const rawSize = Number.parseInt(String(req.query.pageSize ?? '25'), 10) || 25;
  const pageSize = Math.min(Math.max(1, rawSize), maxPageSize);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to };
}
