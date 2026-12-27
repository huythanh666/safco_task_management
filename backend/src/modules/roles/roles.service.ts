import { prisma } from '../../config/prisma';
import { NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';

export class RolesService {
  static async listRoles() {
    const roles = await prisma.role.findMany({
      include: {
        rolePermissions: { include: { permission: true } },
        _count: { select: { userRoles: true } },
      },
      orderBy: { id: 'asc' },
    });
    return roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      userCount: r._count.userRoles,
      permissions: r.rolePermissions.map((rp) => rp.permission),
    }));
  }

  static listPermissions() {
    return prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  }

  static async updateRolePermissions(roleId: number, permissionIds: number[], actorId: number, requestId?: string) {
    const role = await prisma.role.findUnique({ where: { id: roleId } });
    if (!role) throw new NotFoundError('Không tìm thấy vai trò.');

    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
          skipDuplicates: true,
        });
      }
    });

    await AuditService.log({
      actorId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      resourceType: 'Role',
      resourceId: roleId,
      requestId,
      metadata: { permissionIds },
    });

    return this.listRoles();
  }
}
