import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { RolesService } from './roles.service';

export class RolesController {
  static async listRoles(_req: Request, res: Response, next: NextFunction) {
    try {
      const roles = await RolesService.listRoles();
      return sendSuccess(res, roles);
    } catch (err) {
      next(err);
    }
  }

  static async listPermissions(_req: Request, res: Response, next: NextFunction) {
    try {
      const permissions = await RolesService.listPermissions();
      return sendSuccess(res, permissions);
    } catch (err) {
      next(err);
    }
  }

  static async updateRolePermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const roleId = Number(req.params.id);
      const { permissionIds } = req.body;
      const roles = await RolesService.updateRolePermissions(
        roleId,
        permissionIds,
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, roles);
    } catch (err) {
      next(err);
    }
  }
}
