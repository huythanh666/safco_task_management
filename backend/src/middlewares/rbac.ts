import { RoleCode } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export function requireRoles(...allowedRoles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      return next(
        new ForbiddenError(`Yêu cầu một trong các vai trò: ${allowedRoles.join(', ')}.`)
      );
    }
    next();
  };
}

export function requirePermissions(...requiredPermissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }
    if (req.user.roles.includes(RoleCode.SUPER_ADMIN)) {
      return next();
    }
    const hasAll = requiredPermissions.every((p) => req.user!.permissions.includes(p));
    if (!hasAll) {
      return next(new ForbiddenError('Bạn không có quyền truy cập chức năng này.'));
    }
    next();
  };
}

export function hasAnyRole(user: Express.Request['user'], roles: RoleCode[]): boolean {
  if (!user) return false;
  return user.roles.some((r) => roles.includes(r));
}
