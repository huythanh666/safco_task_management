import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { NotificationsService } from './notifications.service';

export class NotificationsController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
      const unreadOnly = req.query.unreadOnly === 'true';
      const { items, total, unreadCount } = await NotificationsService.listForUser(req.user!.id, {
        page,
        limit,
        unreadOnly,
      });

      const totalPages = Math.max(1, Math.ceil(total / limit));
      return res.status(200).json({
        success: true,
        data: items,
        unreadCount,
        pagination: { page, limit, total, totalPages },
        meta: { requestId: res.locals.requestId },
      });
    } catch (err) {
      next(err);
    }
  }

  static async markRead(req: Request, res: Response, next: NextFunction) {
    try {
      await NotificationsService.markRead(req.user!.id, Number(req.params.id));
      return sendSuccess(res, { message: 'Đã đánh dấu đã đọc.' });
    } catch (err) {
      next(err);
    }
  }

  static async markAllRead(req: Request, res: Response, next: NextFunction) {
    try {
      await NotificationsService.markAllRead(req.user!.id);
      return sendSuccess(res, { message: 'Đã đánh dấu tất cả thông báo là đã đọc.' });
    } catch (err) {
      next(err);
    }
  }
}
