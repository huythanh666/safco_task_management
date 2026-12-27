import { NextFunction, Request, Response } from 'express';
import { NotFoundError } from '../../utils/errors';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { AuditService } from './audit.service';

export class AuditController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
      const actorId = req.query.actorId ? Number(req.query.actorId) : undefined;
      const action = req.query.action ? String(req.query.action) : undefined;
      const resourceType = req.query.resourceType ? String(req.query.resourceType) : undefined;
      const fromDate = req.query.fromDate ? new Date(String(req.query.fromDate)) : undefined;
      const toDate = req.query.toDate ? new Date(String(req.query.toDate)) : undefined;

      const { items, total } = await AuditService.list({
        page,
        limit,
        actorId,
        action,
        resourceType,
        fromDate,
        toDate,
      });

      return sendPaginated(res, items, { page, limit, total });
    } catch (err) {
      next(err);
    }
  }

  static async loginHistory(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
      const userId = req.query.userId ? Number(req.query.userId) : undefined;
      const action = req.query.action ? String(req.query.action) : undefined;
      const search = req.query.search ? String(req.query.search) : undefined;
      const fromDate = req.query.fromDate ? new Date(`${String(req.query.fromDate)}T00:00:00+07:00`) : undefined;
      const toDate = req.query.toDate ? new Date(`${String(req.query.toDate)}T23:59:59+07:00`) : undefined;

      const result = await AuditService.getLoginHistory({
        page,
        limit,
        userId,
        action,
        search,
        fromDate,
        toDate,
      });

      return sendSuccess(res, {
        summary: result.summary,
        items: result.items,
        pagination: {
          page,
          limit,
          total: result.total,
          totalPages: Math.max(1, Math.ceil(result.total / limit)),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async activeSessions(_req: Request, res: Response, next: NextFunction) {
    try {
      const sessions = await AuditService.listActiveSessions();
      return sendSuccess(res, sessions);
    } catch (err) {
      next(err);
    }
  }

  static async revokeSession(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AuditService.revokeSession(Number(req.params.id), req.user!.id);
      if (!result) throw new NotFoundError('Không tìm thấy phiên đăng nhập.');
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
}
