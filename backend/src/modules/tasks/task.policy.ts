import { HierarchyLevel, Prisma, RoleCode } from '@prisma/client';
import { AuthUser } from '../../middlewares/auth';
import { ForbiddenError } from '../../utils/errors';

export const HIERARCHY_RANK: Record<HierarchyLevel, number> = {
  SSS: 4,
  SS: 3,
  S: 2,
  STAFF: 1,
};

export const HIERARCHY_DISPLAY_LABELS: Record<HierarchyLevel, string> = {
  SSS: 'Ban điều hành',
  SS: 'Quản lý',
  S: 'Trưởng nhóm',
  STAFF: 'Nhân viên',
};

export function isExecutive(user: AuthUser): boolean {
  return (
    user.roles.includes(RoleCode.SUPER_ADMIN) ||
    user.roles.includes(RoleCode.DIRECTOR) ||
    user.hierarchyLevel === HierarchyLevel.SSS ||
    user.hierarchyLevel === HierarchyLevel.SS
  );
}

export function isSuperior(user: AuthUser): boolean {
  return (
    isExecutive(user) ||
    user.hierarchyLevel === HierarchyLevel.S ||
    user.roles.includes(RoleCode.DEPARTMENT_LEAD)
  );
}

export function isDepartmentLead(user: AuthUser): boolean {
  return user.hierarchyLevel === HierarchyLevel.S || user.roles.includes(RoleCode.DEPARTMENT_LEAD);
}

export function assertCanAssignToTarget(
  assigner: AuthUser,
  target: { id: number; fullName: string; hierarchyLevel: HierarchyLevel }
): void {
  if (target.hierarchyLevel === HierarchyLevel.SSS) {
    throw new ForbiddenError(
      `Không thể giao việc cho ${target.fullName} (${HIERARCHY_DISPLAY_LABELS.SSS}).`,
      'HIERARCHY_VIOLATION'
    );
  }
  if (assigner.roles.includes(RoleCode.SUPER_ADMIN) || assigner.hierarchyLevel === HierarchyLevel.SSS) {
    return;
  }
  const assignerRank = HIERARCHY_RANK[assigner.hierarchyLevel] ?? 1;
  const targetRank = HIERARCHY_RANK[target.hierarchyLevel] ?? 1;

  if (targetRank >= assignerRank && target.id !== assigner.id) {
    throw new ForbiddenError(
      `Cấp bậc ${HIERARCHY_DISPLAY_LABELS[assigner.hierarchyLevel]} không thể giao việc cho ${target.fullName} (${HIERARCHY_DISPLAY_LABELS[target.hierarchyLevel]}).`,
      'HIERARCHY_VIOLATION'
    );
  }
}

/**
 * Builds Prisma WHERE filter enforcing strict row-level access control (anti-IDOR)
 * for listing tasks based on user role, led/S-managed departments, and direct assignments.
 */
export function buildTaskScopeWhere(user: AuthUser): Prisma.TaskWhereInput {
  if (isExecutive(user)) {
    return { deletedAt: null };
  }

  const orConditions: Prisma.TaskWhereInput[] = [
    { mainAssigneeId: user.id },
    { createdBy: user.id },
    { assignees: { some: { userId: user.id } } },
    { subtasks: { some: { assignedTo: user.id, deletedAt: null } } },
  ];

  if (user.ledDepartmentIds.length > 0) {
    orConditions.push({ assignedDepartmentId: { in: user.ledDepartmentIds } });
  }

  return {
    deletedAt: null,
    OR: orConditions,
  };
}

export interface TaskAccessSubject {
  id: number;
  assignmentType?: 'DIRECT' | 'DEPARTMENT';
  createdBy: number;
  mainAssigneeId: number;
  assignedDepartmentId: number | null;
  assignees?: Array<{ userId: number }>;
  subtasks?: Array<{ assignedTo: number; deletedAt?: Date | null }>;
}

export function canViewTask(user: AuthUser, task: TaskAccessSubject): boolean {
  if (isExecutive(user)) return true;
  if (task.createdBy === user.id || task.mainAssigneeId === user.id) return true;
  if (task.assignedDepartmentId && user.ledDepartmentIds.includes(task.assignedDepartmentId)) return true;
  if (task.assignees?.some((a) => a.userId === user.id)) return true;
  if (task.subtasks?.some((s) => s.assignedTo === user.id && !s.deletedAt)) return true;
  return false;
}

export function assertCanViewTask(user: AuthUser, task: TaskAccessSubject): void {
  if (!canViewTask(user, task)) {
    throw new ForbiddenError('Bạn không có quyền truy cập công việc này.', 'TASK_ACCESS_DENIED');
  }
}

export function canManageDepartmentTask(user: AuthUser, task: TaskAccessSubject): boolean {
  if (isExecutive(user)) return true;
  if (task.assignedDepartmentId && user.ledDepartmentIds.includes(task.assignedDepartmentId)) return true;
  return false;
}

export function canWorkOnTask(user: AuthUser, task: TaskAccessSubject): boolean {
  if (task.mainAssigneeId === user.id) return true;
  if (task.assignees?.some((a) => a.userId === user.id)) return true;
  if (
    task.assignmentType === 'DEPARTMENT' &&
    task.assignedDepartmentId &&
    user.ledDepartmentIds.includes(task.assignedDepartmentId)
  ) {
    return true;
  }
  return false;
}

export function canApproveParentTask(user: AuthUser, task: TaskAccessSubject): boolean {
  if (isExecutive(user)) return true;
  if (task.createdBy === user.id && user.permissions.includes('task:approve')) return true;
  return false;
}
