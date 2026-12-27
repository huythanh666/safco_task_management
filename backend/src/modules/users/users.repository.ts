import { Prisma, RoleCode, UserStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';

const userSelect = {
  id: true,
  employeeCode: true,
  fullName: true,
  jobTitle: true,
  hierarchyLevel: true,
  email: true,
  phone: true,
  avatarUrl: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  userRoles: {
    include: { role: { select: { id: true, code: true, name: true } } },
  },
  departmentMembers: {
    include: { department: { select: { id: true, code: true, name: true } } },
  },
  ledDepartments: {
    where: { deletedAt: null },
    select: { id: true, code: true, name: true },
  },
} satisfies Prisma.UserSelect;

export class UsersRepository {
  static async list(params: {
    page: number;
    limit: number;
    search?: string;
    departmentId?: number;
    role?: RoleCode;
    hierarchyLevel?: import('@prisma/client').HierarchyLevel;
    status?: UserStatus;
  }) {
    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (params.search) {
      where.OR = [
        { fullName: { contains: params.search } },
        { email: { contains: params.search } },
        { employeeCode: { contains: params.search } },
        { jobTitle: { contains: params.search } },
      ];
    }
    if (params.status) where.status = params.status;
    if (params.hierarchyLevel) where.hierarchyLevel = params.hierarchyLevel;
    if (params.departmentId) {
      where.departmentMembers = { some: { departmentId: params.departmentId } };
    }
    if (params.role) {
      where.userRoles = { some: { role: { code: params.role } } };
    }

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: { employeeCode: 'asc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.user.count({ where }),
    ]);

    return { items, total };
  }

  static findById(id: number) {
    return prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: userSelect,
    });
  }
}
