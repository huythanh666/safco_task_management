import { prisma } from '../../config/prisma';

export class AuthRepository {
  static findUserByEmail(identifier: string) {
    const clean = identifier.trim().toLowerCase();
    const withoutDomain = clean.includes('@') ? clean.split('@')[0] : clean;
    const withSafcoDomain = clean.includes('@') ? clean : `${clean}@safco.vn`;
    return prisma.user.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { email: clean },
          { email: withoutDomain },
          { email: withSafcoDomain },
          { employeeCode: clean.toUpperCase() },
        ],
      },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
        departmentMembers: {
          include: { department: { select: { id: true, code: true, name: true } } },
        },
        ledDepartments: {
          where: { deletedAt: null, isActive: true },
          select: { id: true, code: true, name: true },
        },
      },
    });
  }

  static findUserById(id: number) {
    return prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
        departmentMembers: {
          include: { department: { select: { id: true, code: true, name: true } } },
        },
        ledDepartments: {
          where: { deletedAt: null, isActive: true },
          select: { id: true, code: true, name: true },
        },
      },
    });
  }

  static createRefreshToken(data: {
    userId: number;
    tokenHash: string;
    familyId: string;
    expiresAt: Date;
    ipAddress?: string;
    userAgent?: string;
  }) {
    return prisma.refreshToken.create({ data });
  }

  static findRefreshTokenByHash(tokenHash: string) {
    return prisma.refreshToken.findUnique({ where: { tokenHash } });
  }

  static revokeTokenFamily(familyId: string) {
    return prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
