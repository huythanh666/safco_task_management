import { ApprovalStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { ApprovalsService } from './approvals.service';

export class ApprovalsController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ApprovalsService.list(req.user!, {
        status: req.query.status as ApprovalStatus | undefined,
        scope: req.query.scope as 'to_review' | 'requested' | 'all' | undefined,
      });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async requestTaskExtension(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ApprovalsService.requestTaskExtension(req.user!, Number(req.params.taskId), req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async requestSubtaskExtension(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ApprovalsService.requestSubtaskExtension(req.user!, Number(req.params.subtaskId), req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ApprovalsService.approve(req.user!, Number(req.params.id), req.body?.reviewerComment);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ApprovalsService.reject(req.user!, Number(req.params.id), req.body.reviewerComment);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
