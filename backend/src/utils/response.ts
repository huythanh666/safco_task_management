import { Response } from 'express';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

function serializeBigInt<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, val) => (typeof val === 'bigint' ? val.toString() : val))
  );
}

export function sendSuccess<T>(res: Response, data: T, statusCode = 200, extraMeta?: Record<string, unknown>) {
  return res.status(statusCode).json({
    success: true,
    data: serializeBigInt(data),
    meta: {
      requestId: res.locals.requestId,
      ...extraMeta,
    },
  });
}

export function sendPaginated<T>(
  res: Response,
  data: T[],
  pagination: { page: number; limit: number; total: number },
  statusCode = 200
) {
  const totalPages = Math.max(1, Math.ceil(pagination.total / pagination.limit));
  return res.status(statusCode).json({
    success: true,
    data: serializeBigInt(data),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total: pagination.total,
      totalPages,
    },
    meta: {
      requestId: res.locals.requestId,
    },
  });
}
