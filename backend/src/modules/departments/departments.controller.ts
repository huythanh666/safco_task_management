import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { DepartmentsService } from './departments.service';

export class DepartmentsController {
  static async list(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DepartmentsService.list();
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DepartmentsService.getById(Number(req.params.id));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DepartmentsService.create(req.body, req.user!.id, res.locals.requestId);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DepartmentsService.update(
        Number(req.params.id),
        req.body,
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async addMember(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DepartmentsService.addMember(
        Number(req.params.id),
        req.body.userId,
        req.body.isPrimary,
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async removeMember(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DepartmentsService.removeMember(
        Number(req.params.id),
        Number(req.params.userId),
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
