import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { DeadlinesService } from './deadlines.service';

export class DeadlinesController {
  static async dashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DeadlinesService.getDashboard(req.user!);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async listHolidays(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DeadlinesService.listHolidays();
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async createHoliday(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DeadlinesService.createHoliday(req.body, req.user!.id);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async deleteHoliday(req: Request, res: Response, next: NextFunction) {
    try {
      await DeadlinesService.deleteHoliday(Number(req.params.id));
      return sendSuccess(res, { message: 'Đã xóa ngày nghỉ lễ.' });
    } catch (err) {
      next(err);
    }
  }

  static async listTaskReminders(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DeadlinesService.listTaskReminders(req.user!, Number(req.params.taskId));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async getReminderSchedule(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DeadlinesService.getReminderSchedule();
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async updateReminderSchedule(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DeadlinesService.updateReminderSchedule(req.body, req.user!.id, res.locals.requestId);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
