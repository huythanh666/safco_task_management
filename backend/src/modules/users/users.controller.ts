import { HierarchyLevel, RoleCode, UserStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { UsersService } from './users.service';

export class UsersController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 20;
      const { items, total } = await UsersService.list({
        page,
        limit,
        search: req.query.search ? String(req.query.search) : undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        role: req.query.role as RoleCode | undefined,
        hierarchyLevel: req.query.hierarchyLevel as HierarchyLevel | undefined,
        status: req.query.status as UserStatus | undefined,
      });
      return sendPaginated(res, items, { page, limit, total });
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await UsersService.getById(Number(req.params.id));
      return sendSuccess(res, user);
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await UsersService.create(req.body, req.user!.id, res.locals.requestId);
      return sendSuccess(res, user, 201);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await UsersService.update(Number(req.params.id), req.body, req.user!.id, res.locals.requestId);
      return sendSuccess(res, user);
    } catch (err) {
      next(err);
    }
  }

  static async updateProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await UsersService.update(req.user!.id, req.body, req.user!.id, res.locals.requestId);
      return sendSuccess(res, user);
    } catch (err) {
      next(err);
    }
  }

  static async assignRoles(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await UsersService.update(
        Number(req.params.id),
        { roles: req.body.roles },
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, user);
    } catch (err) {
      next(err);
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction) {
    try {
      await UsersService.softDelete(Number(req.params.id), req.user!.id, res.locals.requestId);
      return sendSuccess(res, { message: 'Đã vô hiệu hóa tài khoản nhân viên.' });
    } catch (err) {
      next(err);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await UsersService.resetPassword(
        Number(req.params.id),
        req.user!.id,
        req.body,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
