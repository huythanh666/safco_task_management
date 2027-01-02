import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { HandoverService } from './handover.service';
import { WorkloadService } from './workload.service';

export class HandoverController {
  static async workloadOverview(req: Request, res: Response, next: NextFunction) {
    try {
      const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
      const data = await WorkloadService.getOverview(req.user!, { departmentId });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async pendingWork(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await HandoverService.getPendingWorkForUser(req.user!, Number(req.params.userId));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await HandoverService.executeHandover(req.user!, req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async history(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await HandoverService.listHistory(req.user!, {
        fromUserId: req.query.fromUserId ? Number(req.query.fromUserId) : undefined,
        toUserId: req.query.toUserId ? Number(req.query.toUserId) : undefined,
        reasonType: typeof req.query.reasonType === 'string' ? req.query.reasonType : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
