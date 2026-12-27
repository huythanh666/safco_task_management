import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { SubtasksService } from './subtasks.service';

export class SubtasksController {
  static async listByTask(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.listByTask(req.user!, Number(req.params.taskId));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.create(req.user!, Number(req.params.taskId), req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.getById(req.user!, Number(req.params.id));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.update(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async accept(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.accept(req.user!, Number(req.params.id));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async updateProgress(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.updateProgress(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async submit(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.submit(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.approve(req.user!, Number(req.params.id), req.body?.comment);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async requestRevision(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubtasksService.requestRevision(req.user!, Number(req.params.id), req.body.comment);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
