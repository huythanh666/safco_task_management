import { NextFunction, Request, Response } from 'express';
import { sendPaginated } from '../../utils/response';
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
}
