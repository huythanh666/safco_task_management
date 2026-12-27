import { Prisma } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const requestId = res.locals.requestId;

  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      error: {
        code: `UPLOAD_${err.code}`,
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Tệp tải lên vượt quá dung lượng tối đa cho phép.'
            : err.code === 'LIMIT_FILE_COUNT'
            ? 'Vượt quá số lượng tệp tối đa trong một lần tải lên (tối đa 10 tệp).'
            : `Lỗi tải tệp lên: ${err.message}`,
      },
      meta: { requestId },
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
      meta: { requestId },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })),
      },
      meta: { requestId },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_ENTRY',
          message: 'Dữ liệu đã tồn tại (trùng khóa duy nhất).',
          details: err.meta,
        },
        meta: { requestId },
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Không tìm thấy bản ghi tương ứng.',
        },
        meta: { requestId },
      });
    }
  }

  if (env.NODE_ENV !== 'test') {
    console.error(`[ERROR ${requestId}]`, err);
  }

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
    },
    meta: { requestId },
  });
}
