import { HierarchyLevel, RoleCode, UserStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { UnauthorizedError } from '../utils/errors';
import { verifyAccessToken } from '../utils/jwt';

export interface AuthUser {
  id: number;
  employeeCode: string;
  fullName: string;
  jobTitle: string | null;
  hierarchyLevel: HierarchyLevel;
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

    const departmentIds = user.departmentMembers.map((dm) => dm.departmentId);
    const ledSet = new Set<number>(user.ledDepartments.map((d) => d.id));
    // Every S-level manager in a department can manage & subdivide tasks assigned to that department
    if (user.hierarchyLevel === HierarchyLevel.S) {
      for (const did of departmentIds) {
        ledSet.add(did);
      }
    }

    req.user = {
      id: user.id,
      employeeCode: user.employeeCode,
      fullName: user.fullName,
      jobTitle: user.jobTitle,
      hierarchyLevel: user.hierarchyLevel,
      email: user.email,
      roles,
      permissions: Array.from(permissionSet),
      departmentIds,
      ledDepartmentIds: Array.from(ledSet),
    };

    next();
  } catch (err) {
    next(err);
  }
}
