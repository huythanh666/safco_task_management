import { HierarchyLevel, RoleCode, UserStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';
import { PasswordPolicyService } from '../auth/passwordPolicy.service';
import { ZaloService } from '../zalo/zalo.service';
import { UsersRepository } from './users.repository';

function mapUser(u: NonNullable<Awaited<ReturnType<typeof UsersRepository.findById>>>) {
  return {
    id: u.id,
    employeeCode: u.employeeCode,
    fullName: u.fullName,
    jobTitle: u.jobTitle,
    hierarchyLevel: u.hierarchyLevel,
    email: u.email,
    phone: u.phone,
    avatarUrl: u.avatarUrl,
    status: u.status,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    roles: u.userRoles.map((ur) => ur.role.code),
    departments: u.departmentMembers.map((dm) => ({
      ...dm.department,
      isPrimary: dm.isPrimary,
    })),
    ledDepartments: u.ledDepartments,
  };
}

export class UsersService {
  static async list(params: {
    page: number;
    limit: number;
    search?: string;
    departmentId?: number;
    role?: RoleCode;
    hierarchyLevel?: HierarchyLevel;
    status?: UserStatus;
  }) {
    const { items, total } = await UsersRepository.list(params);
    return { items: items.map(mapUser), total };
  }

  static async getById(id: number) {
    const user = await UsersRepository.findById(id);
    if (!user) throw new NotFoundError('Không tìm thấy nhân viên.');
    return mapUser(user);
  }

  static async create(
    input: {
      employeeCode: string;
      fullName: string;
      jobTitle?: string | null;
      hierarchyLevel?: HierarchyLevel;
      email: string;
      phone?: string | null;
      password: string;
      roles: RoleCode[];
      departmentIds: number[];
      primaryDepartmentId?: number | null;
    },
    actorId: number,
    requestId?: string
  ) {
    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: input.email }, { employeeCode: input.employeeCode }] },
    });
    if (existing) {
      throw new ConflictError('Email hoặc mã nhân viên đã tồn tại.', 'USER_ALREADY_EXISTS');
    }

    const dbRoles = await prisma.role.findMany({ where: { code: { in: input.roles } } });
    if (dbRoles.length !== input.roles.length) {
      throw new BadRequestError('Vai trò không hợp lệ.');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const deptIds = Array.from(
      new Set([
        ...input.departmentIds,
        ...(input.primaryDepartmentId ? [input.primaryDepartmentId] : []),
      ])
    );

    const createdId = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          employeeCode: input.employeeCode,
          fullName: input.fullName,
          jobTitle: input.jobTitle ?? null,
          hierarchyLevel: input.hierarchyLevel ?? HierarchyLevel.STAFF,
          email: input.email,
          phone: input.phone ?? null,
          passwordHash,
          status: UserStatus.ACTIVE,
        },
      });

      await tx.userRole.createMany({
        data: dbRoles.map((r) => ({ userId: user.id, roleId: r.id })),
      });

      if (deptIds.length > 0) {
        await tx.departmentMember.createMany({
          data: deptIds.map((departmentId, idx) => ({
            departmentId,
            userId: user.id,
            isPrimary: input.primaryDepartmentId ? departmentId === input.primaryDepartmentId : idx === 0,
          })),
          skipDuplicates: true,
        });
      }

      return user.id;
    });

    await AuditService.log({
      actorId,
      action: 'USER_CREATED',
      resourceType: 'User',
      resourceId: createdId,
      requestId,
      metadata: { employeeCode: input.employeeCode, roles: input.roles },
    });

    return this.getById(createdId);
  }

  static async update(
    id: number,
    input: {
      fullName?: string;
      jobTitle?: string | null;
      hierarchyLevel?: HierarchyLevel;
      phone?: string | null;
      avatarUrl?: string | null;
      status?: UserStatus;
      password?: string;
      roles?: RoleCode[];
      departmentIds?: number[];
      primaryDepartmentId?: number | null;
    },
    actorId: number,
    requestId?: string
  ) {
    const existing = await UsersRepository.findById(id);
    if (!existing) throw new NotFoundError('Không tìm thấy nhân viên.');

    const passwordHash = input.password ? await bcrypt.hash(input.password, 10) : undefined;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
          ...(input.hierarchyLevel !== undefined ? { hierarchyLevel: input.hierarchyLevel } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(passwordHash ? { passwordHash } : {}),
        },
      });

      if (input.roles) {
        const dbRoles = await tx.role.findMany({ where: { code: { in: input.roles } } });
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({
          data: dbRoles.map((r) => ({ userId: id, roleId: r.id })),
        });
      }

      if (input.departmentIds) {
        await tx.departmentMember.deleteMany({ where: { userId: id } });
        if (input.departmentIds.length > 0) {
          await tx.departmentMember.createMany({
            data: input.departmentIds.map((departmentId, idx) => ({
              departmentId,
              userId: id,
              isPrimary: input.primaryDepartmentId
                ? departmentId === input.primaryDepartmentId
                : idx === 0,
            })),
            skipDuplicates: true,
          });
        }
      }
    });

    await AuditService.log({
      actorId,
      action: 'USER_UPDATED',
      resourceType: 'User',
      resourceId: id,
      requestId,
      metadata: { updatedFields: Object.keys(input) },
    });

    return this.getById(id);
  }

  static async softDelete(id: number, actorId: number, requestId?: string) {
    if (id === actorId) {
      throw new BadRequestError('Không thể tự xóa tài khoản đang đăng nhập.');
    }
    const existing = await UsersRepository.findById(id);
    if (!existing) throw new NotFoundError('Không tìm thấy nhân viên.');

    await prisma.$transaction([
      prisma.user.update({
        where: { id },
        data: { deletedAt: new Date(), status: UserStatus.INACTIVE },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await AuditService.log({
      actorId,
      action: 'USER_DELETED',
      resourceType: 'User',
      resourceId: id,
      requestId,
    });
  }

  static async resetPassword(
    id: number,
    actorId: number,
    options?: { newPassword?: string; notifyZalo?: boolean },
    requestId?: string
  ) {
    const existing = await UsersRepository.findById(id);
    if (!existing) throw new NotFoundError('Không tìm thấy nhân viên.');

    const tempPassword = options?.newPassword?.trim() || 'Safco@2027';
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { passwordHash } }),
      prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);

    await PasswordPolicyService.setMustChangePassword(id, true, actorId);

    let zaloNotified = false;
    if (options?.notifyZalo !== false) {
      const log = await ZaloService.dispatchForUser({
        userId: id,
        text: `SAFCO - ĐẶT LẠI MẬT KHẨU TÀI KHOẢN\n\nQuản trị viên đã đặt lại mật khẩu tài khoản ${existing.email} (${existing.employeeCode}) của bạn.\nMật khẩu tạm thời: ${tempPassword}\n\nVui lòng đăng nhập và đổi mật khẩu cá nhân ngay khi vào hệ thống.`,
      });
      zaloNotified = log?.status === 'SENT';
    }

    await AuditService.log({
      actorId,
      action: 'USER_PASSWORD_RESET_BY_ADMIN',
      resourceType: 'User',
      resourceId: id,
      requestId,
      metadata: { targetEmail: existing.email, zaloNotified },
    });

    return {
      userId: id,
      employeeCode: existing.employeeCode,
      fullName: existing.fullName,
      email: existing.email,
      tempPassword,
      zaloNotified,
    };
  }
}
