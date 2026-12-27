import { RoleCode, UserStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { UnauthorizedError } from '../utils/errors';
import { verifyAccessToken } from '../utils/jwt';

export interface AuthUser {
  id: number;
  employeeCode: string;
  fullName: string;
  email: string;
  roles: RoleCode[];
  permissions: string[];
  departmentIds: number[];
  ledDepartmentIds: number[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Thiếu token xác thực (Authorization Bearer).');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedError('Token xác thực trống.');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedError('Access token không hợp lệ hoặc đã hết hạn.');
    }

    const user = await prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
        departmentMembers: { select: { departmentId: true } },
        ledDepartments: { where: { deletedAt: null, isActive: true }, select: { id: true } },
      },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedError('Tài khoản không tồn tại hoặc đã bị khóa.');
    }

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissionSet = new Set<string>();
    for (const ur of user.userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permissionSet.add(rp.permission.code);
      }
    }

    req.user = {
      id: user.id,
      employeeCode: user.employeeCode,
      fullName: user.fullName,
      email: user.email,
      roles,
      permissions: Array.from(permissionSet),
      departmentIds: user.departmentMembers.map((dm) => dm.departmentId),
      ledDepartmentIds: user.ledDepartments.map((d) => d.id),
    };

    next();
  } catch (err) {
    next(err);
  }
}
