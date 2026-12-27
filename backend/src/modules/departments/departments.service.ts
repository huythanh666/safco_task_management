import { prisma } from '../../config/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';
import { DepartmentsRepository } from './departments.repository';

export class DepartmentsService {
  static async list() {
    const depts = await DepartmentsRepository.list();
    return depts.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      description: d.description,
      isActive: d.isActive,
      parentDepartment: d.parentDepartment,
      leadUser: d.leadUser,
      memberCount: d._count.members,
      taskCount: d._count.tasks,
      createdAt: d.createdAt,
    }));
  }

  static async getById(id: number) {
    const dept = await DepartmentsRepository.findById(id);
    if (!dept) throw new NotFoundError('Không tìm thấy phòng ban.');
    return {
      ...dept,
      members: dept.members.map((m) => ({
        ...m.user,
        roles: m.user.userRoles.map((ur) => ur.role.code),
        isPrimary: m.isPrimary,
        joinedAt: m.joinedAt,
      })),
    };
  }

  static async create(
    input: {
      code: string;
      name: string;
      description?: string | null;
      parentDepartmentId?: number | null;
      leadUserId: number;
      memberIds: number[];
    },
    actorId: number,
    requestId?: string
  ) {
    const existing = await prisma.department.findUnique({ where: { code: input.code } });
    if (existing) throw new ConflictError('Mã phòng ban đã tồn tại.');

    const lead = await prisma.user.findFirst({ where: { id: input.leadUserId, deletedAt: null } });
    if (!lead) throw new BadRequestError('Trưởng phòng được chọn không tồn tại.');

    const allMemberIds = Array.from(new Set([input.leadUserId, ...input.memberIds]));

    const deptId = await prisma.$transaction(async (tx) => {
      const created = await tx.department.create({
        data: {
          code: input.code,
          name: input.name,
          description: input.description ?? null,
          parentDepartmentId: input.parentDepartmentId ?? null,
          leadUserId: input.leadUserId,
        },
      });

      await tx.departmentMember.createMany({
        data: allMemberIds.map((userId) => ({
          departmentId: created.id,
          userId,
          isPrimary: userId === input.leadUserId,
        })),
        skipDuplicates: true,
      });

      return created.id;
    });

    await AuditService.log({
      actorId,
      action: 'DEPARTMENT_CREATED',
      resourceType: 'Department',
      resourceId: deptId,
      requestId,
      metadata: { code: input.code, leadUserId: input.leadUserId },
    });

    return this.getById(deptId);
  }

  static async update(
    id: number,
    input: {
      name?: string;
      description?: string | null;
      parentDepartmentId?: number | null;
      leadUserId?: number;
      isActive?: boolean;
    },
    actorId: number,
    requestId?: string
  ) {
    const existing = await prisma.department.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundError('Không tìm thấy phòng ban.');

    if (input.parentDepartmentId === id) {
      throw new BadRequestError('Phòng ban không thể là phòng ban cha của chính nó.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.department.update({ where: { id }, data: input });
      if (input.leadUserId) {
        await tx.departmentMember.upsert({
          where: { departmentId_userId: { departmentId: id, userId: input.leadUserId } },
          update: {},
          create: { departmentId: id, userId: input.leadUserId, isPrimary: false },
        });
      }
    });

    await AuditService.log({
      actorId,
      action: 'DEPARTMENT_UPDATED',
      resourceType: 'Department',
      resourceId: id,
      requestId,
      metadata: input,
    });

    return this.getById(id);
  }

  static async addMember(departmentId: number, userId: number, isPrimary: boolean, actorId: number, requestId?: string) {
    const [dept, user] = await Promise.all([
      prisma.department.findFirst({ where: { id: departmentId, deletedAt: null } }),
      prisma.user.findFirst({ where: { id: userId, deletedAt: null } }),
    ]);
    if (!dept) throw new NotFoundError('Không tìm thấy phòng ban.');
    if (!user) throw new NotFoundError('Không tìm thấy nhân viên.');

    await prisma.departmentMember.upsert({
      where: { departmentId_userId: { departmentId, userId } },
      update: { isPrimary },
      create: { departmentId, userId, isPrimary },
    });

    await AuditService.log({
      actorId,
      action: 'DEPARTMENT_MEMBER_ADDED',
      resourceType: 'Department',
      resourceId: departmentId,
      requestId,
      metadata: { userId, isPrimary },
    });

    return this.getById(departmentId);
  }

  static async removeMember(departmentId: number, userId: number, actorId: number, requestId?: string) {
    const dept = await prisma.department.findFirst({ where: { id: departmentId, deletedAt: null } });
    if (!dept) throw new NotFoundError('Không tìm thấy phòng ban.');
    if (dept.leadUserId === userId) {
      throw new BadRequestError('Không thể gỡ Trưởng phòng khỏi phòng ban. Hãy đổi Trưởng phòng trước.');
    }

    await prisma.departmentMember.deleteMany({ where: { departmentId, userId } });

    await AuditService.log({
      actorId,
      action: 'DEPARTMENT_MEMBER_REMOVED',
      resourceType: 'Department',
      resourceId: departmentId,
      requestId,
      metadata: { userId },
    });

    return this.getById(departmentId);
  }
}
