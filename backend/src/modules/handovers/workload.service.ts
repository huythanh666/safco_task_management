import { HierarchyLevel, NotificationType, TaskStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { computeIsOverdue } from '../../utils/date';
import { NotificationsService } from '../notifications/notifications.service';
import { isExecutive } from '../tasks/task.policy';
import { ZaloService } from '../zalo/zalo.service';

export const OVERLOAD_THRESHOLD = 10; // Cảnh báo khi > 10 công việc chưa hoàn thành (tức >= 11)
export const LIGHT_LOAD_THRESHOLD = 3; // Nhân sự tải nhẹ <= 3 việc

export type WorkloadStatus = 'OVERLOADED' | 'HIGH' | 'NORMAL' | 'LIGHT';

export interface EmployeeWorkloadItem {
  userId: number;
  employeeCode: string;
  fullName: string;
  jobTitle: string | null;
  hierarchyLevel: HierarchyLevel;
  departmentId: number | null;
  departmentName: string;
  incompleteParentTasks: number;
  incompleteSubtasks: number;
  collaboratorTasks: number;
  totalIncomplete: number;
  overdueCount: number;
  status: WorkloadStatus;
}

export interface OverloadAlertItem {
  employee: EmployeeWorkloadItem;
  excessTasks: number;
  suggestedRebalanceCount: number;
  suggestedReceivers: Array<{
    userId: number;
    employeeCode: string;
    fullName: string;
    departmentName: string;
    totalIncomplete: number;
    sameDepartment: boolean;
  }>;
  message: string;
}

const INCOMPLETE_STATUSES: TaskStatus[] = [
  TaskStatus.NEW,
  TaskStatus.PENDING_ACCEPTANCE,
  TaskStatus.ACCEPTED,
  TaskStatus.IN_PROGRESS,
  TaskStatus.WAITING,
  TaskStatus.SUBMITTED,
  TaskStatus.REVISION_REQUIRED,
];

function classifyWorkload(total: number): WorkloadStatus {
  if (total > OVERLOAD_THRESHOLD) return 'OVERLOADED';
  if (total >= 7) return 'HIGH';
  if (total <= LIGHT_LOAD_THRESHOLD) return 'LIGHT';
  return 'NORMAL';
}

export class WorkloadService {
  static async getOverview(user: AuthUser, options?: { departmentId?: number }) {
    const exec = isExecutive(user);
    const now = new Date();

    const scopedDeptIds = exec
      ? options?.departmentId
        ? [options.departmentId]
        : null
      : options?.departmentId && user.ledDepartmentIds.includes(options.departmentId)
      ? [options.departmentId]
      : user.ledDepartmentIds;

    const employees = await prisma.user.findMany({
      where: {
        deletedAt: null,
        status: 'ACTIVE',
        hierarchyLevel: { not: HierarchyLevel.SSS },
        userRoles: { none: { role: { code: 'SUPER_ADMIN' } } },
        ...(scopedDeptIds && scopedDeptIds.length > 0
          ? { departmentMembers: { some: { departmentId: { in: scopedDeptIds } } } }
          : {}),
      },
      include: {
        departmentMembers: {
          orderBy: { isPrimary: 'desc' },
          include: { department: { select: { id: true, name: true, code: true } } },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const empIds = employees.map((e) => e.id);
    if (empIds.length === 0) {
      return {
        threshold: OVERLOAD_THRESHOLD,
        lightThreshold: LIGHT_LOAD_THRESHOLD,
        summary: {
          totalEmployees: 0,
          overloadedCount: 0,
          highLoadCount: 0,
          normalLoadCount: 0,
          lightLoadCount: 0,
          avgWorkload: 0,
          maxWorkload: 0,
          minWorkload: 0,
        },
        alerts: [] as OverloadAlertItem[],
        employees: [] as EmployeeWorkloadItem[],
      };
    }

    const [activeTasks, activeCollaborations, activeSubtasks] = await Promise.all([
      prisma.task.findMany({
        where: {
          deletedAt: null,
          status: { in: INCOMPLETE_STATUSES },
          mainAssigneeId: { in: empIds },
        },
        select: { id: true, mainAssigneeId: true, currentDeadline: true, status: true },
      }),
      prisma.taskAssignee.findMany({
        where: {
          userId: { in: empIds },
          assigneeRole: 'COLLABORATOR',
          task: { deletedAt: null, status: { in: INCOMPLETE_STATUSES } },
        },
        select: { userId: true, taskId: true },
      }),
      prisma.taskSubtask.findMany({
        where: {
          deletedAt: null,
          status: { in: INCOMPLETE_STATUSES },
          assignedTo: { in: empIds },
        },
        select: { id: true, assignedTo: true, currentDeadline: true, status: true },
      }),
    ]);

    const parentCountMap = new Map<number, number>();
    const subtaskCountMap = new Map<number, number>();
    const collabCountMap = new Map<number, number>();
    const overdueCountMap = new Map<number, number>();

    for (const t of activeTasks) {
      parentCountMap.set(t.mainAssigneeId, (parentCountMap.get(t.mainAssigneeId) ?? 0) + 1);
      if (computeIsOverdue(t.currentDeadline, t.status, now)) {
        overdueCountMap.set(t.mainAssigneeId, (overdueCountMap.get(t.mainAssigneeId) ?? 0) + 1);
      }
    }
    for (const c of activeCollaborations) {
      collabCountMap.set(c.userId, (collabCountMap.get(c.userId) ?? 0) + 1);
    }
    for (const s of activeSubtasks) {
      subtaskCountMap.set(s.assignedTo, (subtaskCountMap.get(s.assignedTo) ?? 0) + 1);
      if (computeIsOverdue(s.currentDeadline, s.status, now)) {
        overdueCountMap.set(s.assignedTo, (overdueCountMap.get(s.assignedTo) ?? 0) + 1);
      }
    }

    const items: EmployeeWorkloadItem[] = employees
      .map((emp) => {
        const primaryDept = emp.departmentMembers[0]?.department;
        const incompleteParentTasks = parentCountMap.get(emp.id) ?? 0;
        const incompleteSubtasks = subtaskCountMap.get(emp.id) ?? 0;
        const collaboratorTasks = collabCountMap.get(emp.id) ?? 0;
        const totalIncomplete = incompleteParentTasks + incompleteSubtasks;
        const overdueCount = overdueCountMap.get(emp.id) ?? 0;
        return {
          userId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          jobTitle: emp.jobTitle,
          hierarchyLevel: emp.hierarchyLevel,
          departmentId: primaryDept?.id ?? null,
          departmentName: primaryDept?.name ?? 'Chưa phân phòng ban',
          incompleteParentTasks,
          incompleteSubtasks,
          collaboratorTasks,
          totalIncomplete,
          overdueCount,
          status: classifyWorkload(totalIncomplete),
        };
      })
      .sort((a, b) => b.totalIncomplete - a.totalIncomplete || b.overdueCount - a.overdueCount);

    const totalSum = items.reduce((acc, i) => acc + i.totalIncomplete, 0);
    const maxWorkload = items[0]?.totalIncomplete ?? 0;
    const minWorkload = items[items.length - 1]?.totalIncomplete ?? 0;

    const overloaded = items.filter((i) => i.totalIncomplete > OVERLOAD_THRESHOLD);
    const alerts: OverloadAlertItem[] = overloaded.map((emp) => {
      // Prefer same-department colleagues with lighter load first, then company-wide
      const candidates = items
        .filter((other) => other.userId !== emp.userId && other.totalIncomplete < OVERLOAD_THRESHOLD)
        .sort((a, b) => {
          const sameA = a.departmentId && a.departmentId === emp.departmentId ? 0 : 1;
          const sameB = b.departmentId && b.departmentId === emp.departmentId ? 0 : 1;
          if (sameA !== sameB) return sameA - sameB;
          return a.totalIncomplete - b.totalIncomplete;
        })
        .slice(0, 4);

      const bestCandidate = candidates[0];
      const excessTasks = emp.totalIncomplete - OVERLOAD_THRESHOLD;
      const suggestedRebalanceCount = bestCandidate
        ? Math.max(1, Math.min(excessTasks + 2, Math.floor((emp.totalIncomplete - bestCandidate.totalIncomplete) / 2)))
        : excessTasks;

      const message = bestCandidate
        ? `${emp.fullName} đang có ${emp.totalIncomplete} công việc chưa hoàn thành (vượt ngưỡng ${OVERLOAD_THRESHOLD}), trong khi ${bestCandidate.fullName} chỉ có ${bestCandidate.totalIncomplete} việc — đề xuất chuyển giao khoảng ${suggestedRebalanceCount} việc để cân bằng tải.`
        : `${emp.fullName} đang có ${emp.totalIncomplete} công việc chưa hoàn thành (vượt ngưỡng cảnh báo ${OVERLOAD_THRESHOLD} việc) — cần điều phối giảm tải.`;

      return {
        employee: emp,
        excessTasks,
        suggestedRebalanceCount,
        suggestedReceivers: candidates.map((c) => ({
          userId: c.userId,
          employeeCode: c.employeeCode,
          fullName: c.fullName,
          departmentName: c.departmentName,
          totalIncomplete: c.totalIncomplete,
          sameDepartment: !!c.departmentId && c.departmentId === emp.departmentId,
        })),
        message,
      };
    });

    return {
      threshold: OVERLOAD_THRESHOLD,
      lightThreshold: LIGHT_LOAD_THRESHOLD,
      summary: {
        totalEmployees: items.length,
        overloadedCount: overloaded.length,
        highLoadCount: items.filter((i) => i.status === 'HIGH').length,
        normalLoadCount: items.filter((i) => i.status === 'NORMAL').length,
        lightLoadCount: items.filter((i) => i.status === 'LIGHT').length,
        avgWorkload: items.length > 0 ? Number((totalSum / items.length).toFixed(1)) : 0,
        maxWorkload,
        minWorkload,
      },
      alerts,
      employees: items,
    };
  }

  /**
   * Check a specific employee right after a task/subtask is assigned to them.
   * If they now exceed > 10 incomplete tasks, alert the manager (assigner) + department lead
   * with concrete lighter-load colleague recommendations.
   */
  static async checkAndNotifyOverloadOnAssign(params: {
    assigneeId: number;
    assignerId: number;
    taskId: number;
    workCode: string;
  }): Promise<{ isOverloaded: boolean; totalIncomplete: number; message?: string }> {
    try {
      const [parentCount, subtaskCount] = await Promise.all([
        prisma.task.count({
          where: {
            deletedAt: null,
            status: { in: INCOMPLETE_STATUSES },
            mainAssigneeId: params.assigneeId,
          },
        }),
        prisma.taskSubtask.count({
          where: {
            deletedAt: null,
            status: { in: INCOMPLETE_STATUSES },
            assignedTo: params.assigneeId,
          },
        }),
      ]);

      const totalIncomplete = parentCount + subtaskCount;
      if (totalIncomplete <= OVERLOAD_THRESHOLD) {
        return { isOverloaded: false, totalIncomplete };
      }

      const assignee = await prisma.user.findUnique({
        where: { id: params.assigneeId },
        include: {
          departmentMembers: {
            orderBy: { isPrimary: 'desc' },
            take: 1,
            include: { department: { select: { id: true, name: true, leadUserId: true } } },
          },
        },
      });
      if (!assignee) return { isOverloaded: false, totalIncomplete };

      const dept = assignee.departmentMembers[0]?.department;

      // Find lightest colleague in same department (or company) for actionable recommendation
      const peers = await prisma.user.findMany({
        where: {
          id: { not: params.assigneeId },
          deletedAt: null,
          status: 'ACTIVE',
          hierarchyLevel: { not: HierarchyLevel.SSS },
          userRoles: { none: { role: { code: 'SUPER_ADMIN' } } },
          ...(dept ? { departmentMembers: { some: { departmentId: dept.id } } } : {}),
        },
        select: { id: true, fullName: true },
        take: 30,
      });

      let lightestPeer: { fullName: string; count: number } | null = null;
      if (peers.length > 0) {
        const peerIds = peers.map((p) => p.id);
        const [pTasks, pSubs] = await Promise.all([
          prisma.task.groupBy({
            by: ['mainAssigneeId'],
            where: { deletedAt: null, status: { in: INCOMPLETE_STATUSES }, mainAssigneeId: { in: peerIds } },
            _count: { _all: true },
          }),
          prisma.taskSubtask.groupBy({
            by: ['assignedTo'],
            where: { deletedAt: null, status: { in: INCOMPLETE_STATUSES }, assignedTo: { in: peerIds } },
            _count: { _all: true },
          }),
        ]);
        const map = new Map<number, number>();
        for (const r of pTasks) map.set(r.mainAssigneeId, (map.get(r.mainAssigneeId) ?? 0) + r._count._all);
        for (const r of pSubs) map.set(r.assignedTo, (map.get(r.assignedTo) ?? 0) + r._count._all);

        for (const p of peers) {
          const c = map.get(p.id) ?? 0;
          if (!lightestPeer || c < lightestPeer.count) {
            lightestPeer = { fullName: p.fullName, count: c };
          }
        }
      }

      const peerHint =
        lightestPeer && lightestPeer.count < totalIncomplete
          ? ` trong khi ${lightestPeer.fullName} chỉ có ${lightestPeer.count} việc.`
          : '.';

      const alertBody = `Nhân sự ${assignee.fullName} (${assignee.employeeCode}) hiện đang có ${totalIncomplete} công việc chưa hoàn thành (vượt ngưỡng ${OVERLOAD_THRESHOLD})${peerHint} Vui lòng vào mục Điều phối & Chuyển giao để cân bằng tải.`;

      const managerIds = Array.from(
        new Set([params.assignerId, ...(dept?.leadUserId ? [dept.leadUserId] : [])])
      ).filter((id) => id !== params.assigneeId);

      if (managerIds.length > 0) {
        await NotificationsService.createMany(
          managerIds.map((uid) => ({
            userId: uid,
            taskId: params.taskId,
            type: NotificationType.DEADLINE_APPROACHING,
            title: `Cảnh báo quá tải nhân sự: ${assignee.fullName} (${totalIncomplete} việc)`,
            body: alertBody,
          }))
        );

        for (const uid of managerIds) {
          await ZaloService.dispatchForUser({
            userId: uid,
            text: `SAFCO - CẢNH BÁO QUÁ TẢI NHÂN VIÊN\n\n${alertBody}\nCông việc vừa phát sinh: ${params.workCode}`,
          });
        }
      }

      return { isOverloaded: true, totalIncomplete, message: alertBody };
    } catch {
      return { isOverloaded: false, totalIncomplete: 0 };
    }
  }
}
