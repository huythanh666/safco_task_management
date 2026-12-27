import { Prisma, RoleCode } from '@prisma/client';
import { AuthUser } from '../../middlewares/auth';
import { ForbiddenError } from '../../utils/errors';

export function isExecutive(user: AuthUser): boolean {
  return user.roles.includes(RoleCode.SUPER_ADMIN) || user.roles.includes(RoleCode.DIRECTOR);
}

export function isDepartmentLead(user: AuthUser): boolean {
  return user.roles.includes(RoleCode.DEPARTMENT_LEAD);
}

/**
 * Builds Prisma WHERE filter enforcing strict row-level access control (anti-IDOR)
 * for listing tasks based on user role, led departments, and direct assignments.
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
  if (isExecutive(user)) return true;
  if (task.mainAssigneeId === user.id) return true;
  if (task.assignedDepartmentId && user.ledDepartmentIds.includes(task.assignedDepartmentId)) return true;
  if (task.assignees?.some((a) => a.userId === user.id)) return true;
  return false;
}

export function canApproveParentTask(user: AuthUser, task: TaskAccessSubject): boolean {
  if (isExecutive(user)) return true;
  if (task.createdBy === user.id && user.permissions.includes('task:approve')) return true;
  return false;
}
