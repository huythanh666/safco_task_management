import { prisma } from '../../config/prisma';

export class DepartmentsRepository {
  static list() {
    return prisma.department.findMany({
      where: { deletedAt: null },
      include: {
        leadUser: { select: { id: true, employeeCode: true, fullName: true, email: true } },
        parentDepartment: { select: { id: true, code: true, name: true } },
        _count: { select: { members: true, tasks: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  static findById(id: number) {
    return prisma.department.findFirst({
      where: { id, deletedAt: null },
      include: {
        leadUser: { select: { id: true, employeeCode: true, fullName: true, email: true, phone: true } },
        parentDepartment: { select: { id: true, code: true, name: true } },
        members: {
          include: {
            user: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                jobTitle: true,
                hierarchyLevel: true,
                email: true,
                phone: true,
                status: true,
                userRoles: { include: { role: { select: { code: true } } } },
              },
            },
          },
        },
        _count: { select: { tasks: true } },
      },
    });
  }
}
