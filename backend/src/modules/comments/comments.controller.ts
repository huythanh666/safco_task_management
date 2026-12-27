import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { CommentsService } from './comments.service';

export class CommentsController {
  static async listByTask(req: Request, res: Response, next: NextFunction) {
    try {
      const subtaskId = req.query.subtaskId ? Number(req.query.subtaskId) : undefined;
      const data = await CommentsService.listByTask(req.user!, Number(req.params.taskId), subtaskId);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await CommentsService.create(req.user!, Number(req.params.taskId), req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await CommentsService.update(req.user!, Number(req.params.id), req.body.content);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction) {
    try {
      await CommentsService.remove(req.user!, Number(req.params.id));
      return sendSuccess(res, { message: 'Đã xóa bình luận.' });
    } catch (err) {
      next(err);
    }
  }
}
