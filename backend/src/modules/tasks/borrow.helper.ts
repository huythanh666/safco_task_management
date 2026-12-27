import { HierarchyLevel, NotificationType, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { BadRequestError, ConflictError } from '../../utils/errors';
import { NotificationsService } from '../notifications/notifications.service';
import { ZaloService } from '../zalo/zalo.service';
import { assertCanAssignToTarget, isExecutive } from './task.policy';

export interface BorrowManagerInfo {
  id: number;
  fullName: string;
  jobTitle: string | null;
  departmentId: number;
  departmentName: string;
}

export interface CrossDeptBorrowResolution {
  isBorrowed: boolean;
  borrowedFromDeptId: number | null;
  borrowedFromDeptName: string | null;
  targetManagers: BorrowManagerInfo[];
}

/**
 * Validates target employee hierarchy + cross-department borrow rules.
 * When an S-level manager assigns work to an employee outside their department,
 * requires `confirmBorrow === true` (throws 409 BORROW_CONFIRMATION_REQUIRED otherwise)
 * and resolves all S-level managers of the employee's department to notify them.
 */
export async function resolveAssignmentAndBorrow(params: {
  actor: AuthUser;
  targetUserId: number;
  sourceDepartmentId: number | null;
  confirmBorrow: boolean;
}): Promise<{
  targetUser: {
    id: number;
    employeeCode: string;
    fullName: string;
    jobTitle: string | null;
    hierarchyLevel: HierarchyLevel;
    primaryDepartmentId: number | null;
  };
  borrow: CrossDeptBorrowResolution;
}> {
  const targetUser = await prisma.user.findFirst({
    where: { id: params.targetUserId, deletedAt: null, status: 'ACTIVE' },
    include: {
      departmentMembers: {
        include: {
          department: { select: { id: true, name: true, leadUserId: true } },
        },
      },
    },
  });

  if (!targetUser) {
    throw new BadRequestError('Nhân viên được giao việc không tồn tại hoặc đang bị khóa.');
  }

  assertCanAssignToTarget(params.actor, targetUser);

  const primaryMember =
    targetUser.departmentMembers.find((dm) => dm.isPrimary) ?? targetUser.departmentMembers[0];
  const targetDeptIds = targetUser.departmentMembers.map((dm) => dm.departmentId);

  // Determine the actor/task reference departments
  const referenceDeptIds = params.sourceDepartmentId
    ? [params.sourceDepartmentId]
    : params.actor.departmentIds;

  // SSS / SS (Ban Giám Đốc) manage all departments -> no cross-department borrow restriction
  const actorIsCompanyWide = isExecutive(params.actor);
  const isSameDepartment =
    referenceDeptIds.length === 0 ||
    targetDeptIds.some((tid) => referenceDeptIds.includes(tid));

  if (actorIsCompanyWide || isSameDepartment || targetDeptIds.length === 0) {
    return {
      targetUser: {
        id: targetUser.id,
        employeeCode: targetUser.employeeCode,
        fullName: targetUser.fullName,
        jobTitle: targetUser.jobTitle,
        hierarchyLevel: targetUser.hierarchyLevel,
        primaryDepartmentId: primaryMember?.departmentId ?? null,
      },
      borrow: {
        isBorrowed: false,
        borrowedFromDeptId: null,
        borrowedFromDeptName: null,
        targetManagers: [],
      },
    };
  }

  // Target employee belongs to a DIFFERENT department -> find S-level managers (and leadUser) of that department
  const managersRaw = await prisma.departmentMember.findMany({
    where: {
      departmentId: { in: targetDeptIds },
      user: {
        deletedAt: null,
        status: 'ACTIVE',
        hierarchyLevel: HierarchyLevel.S,
      },
    },
    include: {
      user: { select: { id: true, fullName: true, jobTitle: true } },
      department: { select: { id: true, name: true } },
    },
  });

  const managerMap = new Map<number, BorrowManagerInfo>();
  for (const m of managersRaw) {
    if (m.user.id === params.actor.id || m.user.id === targetUser.id) continue;
    managerMap.set(m.user.id, {
      id: m.user.id,
      fullName: m.user.fullName,
      jobTitle: m.user.jobTitle,
      departmentId: m.department.id,
      departmentName: m.department.name,
    });
  }

  // Fallback to department leadUserId if no S-level member found
  if (managerMap.size === 0) {
    for (const dm of targetUser.departmentMembers) {
      if (dm.department.leadUserId && dm.department.leadUserId !== params.actor.id) {
        const lead = await prisma.user.findUnique({
          where: { id: dm.department.leadUserId },
          select: { id: true, fullName: true, jobTitle: true },
        });
        if (lead) {
          managerMap.set(lead.id, {
            id: lead.id,
            fullName: lead.fullName,
            jobTitle: lead.jobTitle,
            departmentId: dm.department.id,
            departmentName: dm.department.name,
          });
        }
      }
    }
  }

  const targetManagers = Array.from(managerMap.values());
  const borrowedFromDept = primaryMember?.department ?? targetUser.departmentMembers[0]?.department;

  if (!params.confirmBorrow) {
    throw new ConflictError(
      `Nhân viên ${targetUser.fullName} thuộc ${borrowedFromDept?.name ?? 'phòng ban khác'}. Vui lòng xác nhận "Mượn người" để giao việc và thông báo cho Trưởng nhóm của phòng ban đó.`,
      'BORROW_CONFIRMATION_REQUIRED',
      {
        employee: {
          id: targetUser.id,
          employeeCode: targetUser.employeeCode,
          fullName: targetUser.fullName,
          jobTitle: targetUser.jobTitle,
        },
        targetDepartment: borrowedFromDept
          ? { id: borrowedFromDept.id, name: borrowedFromDept.name }
          : null,
        targetManagers,
      }
    );
  }

  return {
    targetUser: {
      id: targetUser.id,
      employeeCode: targetUser.employeeCode,
      fullName: targetUser.fullName,
      jobTitle: targetUser.jobTitle,
      hierarchyLevel: targetUser.hierarchyLevel,
      primaryDepartmentId: primaryMember?.departmentId ?? null,
    },
    borrow: {
      isBorrowed: true,
      borrowedFromDeptId: borrowedFromDept?.id ?? null,
      borrowedFromDeptName: borrowedFromDept?.name ?? null,
      targetManagers,
    },
  };
}

export async function notifyManagersOfBorrowedEmployee(
  params: {
    actor: AuthUser;
    taskId: number;
    subtaskId?: number | null;
    workCode: string;
    workTitle: string;
    employeeName: string;
    borrow: CrossDeptBorrowResolution;
  },
  tx?: Prisma.TransactionClient
) {
  if (!params.borrow.isBorrowed || params.borrow.targetManagers.length === 0) return;

  const actorDept = await prisma.departmentMember.findFirst({
    where: { userId: params.actor.id },
    include: { department: { select: { name: true } } },
  });
  const actorDeptName = actorDept?.department.name ?? 'phòng ban khác';

  const title = `Thông báo mượn nhân sự: ${params.employeeName}`;
  const body = `Trưởng nhóm ${params.actor.fullName} (${actorDeptName}) đã giao việc ${params.workCode} ("${params.workTitle}") cho nhân viên ${params.employeeName} thuộc phòng ban của bạn.`;

  if (tx) {
    await NotificationsService.createMany(
      params.borrow.targetManagers.map((m) => ({
        userId: m.id,
        taskId: params.taskId,
        subtaskId: params.subtaskId ?? null,
        type: NotificationType.CROSS_DEPT_BORROW_NOTICE,
        title,
        body,
      })),
      tx
    );
    return;
  }

  for (const m of params.borrow.targetManagers) {
    await ZaloService.dispatchForUser({
      userId: m.id,
      text: `SAFCO - THÔNG BÁO MƯỢN NHÂN SỰ\n\n${body}\n\nVui lòng đăng nhập hệ thống để theo dõi.`,
    });
  }
}
