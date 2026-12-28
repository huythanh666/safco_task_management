import { FileCategory } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { BadRequestError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import { FilesService } from './files.service';

export class FilesController {
  static async listByTask(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = Number(req.params.taskId);
      const subtaskId = req.query.subtaskId ? Number(req.query.subtaskId) : undefined;
      const data = await FilesService.listByTask(req.user!, taskId, subtaskId);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async upload(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = Number(req.params.taskId);
      const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];

      const rawCategory = String(req.body.fileCategory || 'PROGRESS').toUpperCase();
      if (!Object.values(FileCategory).includes(rawCategory as FileCategory)) {
        throw new BadRequestError('Loại tệp (fileCategory) không hợp lệ.');
      }

      const subtaskId = req.body.subtaskId ? Number(req.body.subtaskId) : null;
      const commentId = req.body.commentId ? Number(req.body.commentId) : null;

      const data = await FilesService.upload(
        req.user!,
        taskId,
        uploadedFiles.map((f) => ({
          // Fix latin1 -> utf8 filename decoding for Vietnamese filenames in multipart/form-data
          originalname: Buffer.from(f.originalname, 'latin1').toString('utf8'),
          buffer: f.buffer,
          size: f.size,
        })),
        {
          fileCategory: rawCategory as FileCategory,
          subtaskId,
          commentId,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          requestId: res.locals.requestId,
        }
      );

      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async download(req: Request, res: Response, next: NextFunction) {
    try {
      const fileId = Number(req.params.id);
      const result = await FilesService.getForDownload(req.user!, fileId, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        requestId: res.locals.requestId,
      });

      const encodedName = encodeURIComponent(result.fileName);
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.fileSize));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="download"; filename*=UTF-8''${encodedName}`
      );

      result.stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const fileId = Number(req.params.id);
      await FilesService.softDelete(req.user!, fileId, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, { message: 'Đã xóa tệp đính kèm.' });
    } catch (err) {
      next(err);
    }
  }

  static async review(req: Request, res: Response, next: NextFunction) {
    try {
      const fileId = Number(req.params.id);
      const decision = String(req.body?.decision || '').toUpperCase();
      if (decision !== 'APPROVE' && decision !== 'REJECT') {
        throw new BadRequestError('Quyết định duyệt tệp phải là APPROVE hoặc REJECT.');
      }
      const result = await FilesService.reviewFile(
        req.user!,
        fileId,
        { decision: decision as 'APPROVE' | 'REJECT', note: req.body?.note },
        {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          requestId: res.locals.requestId,
        }
      );
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
}
