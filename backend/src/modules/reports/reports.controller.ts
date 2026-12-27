import { TaskPriority, TaskStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { ReportsService } from './reports.service';

export class ReportsController {
  static async dashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ReportsService.getDashboard(req.user!);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async performance(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ReportsService.getPerformance(req.user!, {
        fromDate: req.query.fromDate ? new Date(String(req.query.fromDate)) : undefined,
        toDate: req.query.toDate ? new Date(String(req.query.toDate)) : undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        assigneeId: req.query.assigneeId ? Number(req.query.assigneeId) : undefined,
        priority: req.query.priority as TaskPriority | undefined,
        status: req.query.status as TaskStatus | undefined,
      });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
