import { ApprovalStatus, ApprovalType, Prisma, TaskPriority, TaskStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { computeIsAtRisk, computeIsOverdue, getVnDayBoundsUtc } from '../../utils/date';
import { buildTaskScopeWhere, isDepartmentLead, isExecutive } from '../tasks/task.policy';

export class ReportsService {
  static async getDashboard(user: AuthUser) {
    const scopeWhere = buildTaskScopeWhere(user);
    const now = new Date();
    const { startUtc: todayStart, endUtc: todayEnd } = getVnDayBoundsUtc(now);
    const in3d = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

    const tasks = await prisma.task.findMany({
      where: scopeWhere,
      include: {
        assignedDepartment: { select: { id: true, code: true, name: true } },
        mainAssignee: { select: { id: true, fullName: true } },
      },
    });

    const totalTasks = tasks.length;
    const newTasks = tasks.filter(
      (t) => t.status === TaskStatus.NEW || t.status === TaskStatus.PENDING_ACCEPTANCE
    ).length;
    const inProgressTasks = tasks.filter(
      (t) =>
        t.status === TaskStatus.ACCEPTED ||
        t.status === TaskStatus.IN_PROGRESS ||
        t.status === TaskStatus.WAITING
    ).length;
    const completedTasks = tasks.filter((t) => t.status === TaskStatus.COMPLETED).length;
    const awaitingApproval = tasks.filter((t) => t.status === TaskStatus.SUBMITTED).length;
    const revisionRequired = tasks.filter((t) => t.status === TaskStatus.REVISION_REQUIRED).length;
    const overdueTasks = tasks.filter((t) => computeIsOverdue(t.currentDeadline, t.status, now)).length;
    const dueToday = tasks.filter(
      (t) =>
        t.status !== TaskStatus.COMPLETED &&
        t.status !== TaskStatus.CANCELLED &&
        t.currentDeadline >= todayStart &&
        t.currentDeadline <= todayEnd
    ).length;
    const dueSoon = tasks.filter(
      (t) =>
        t.status !== TaskStatus.COMPLETED &&
        t.status !== TaskStatus.CANCELLED &&
        t.currentDeadline >= now &&
        t.currentDeadline <= in3d
    ).length;
    const atRiskTasks = tasks.filter((t) =>
      computeIsAtRisk(t.startDate, t.currentDeadline, t.progressPercent, t.status, now)
    ).length;

    const pendingExtensionApprovals = await prisma.taskApproval.count({
      where: { reviewerId: user.id, status: ApprovalStatus.PENDING },
    });

    // Department performance breakdown (for Director / Admin)
    const deptMap = new Map<
      number,
      { departmentId: number; code: string; name: string; total: number; completed: number; overdue: number; avgProgress: number; progressSum: number }
    >();
    for (const t of tasks) {
      if (!t.assignedDepartment) continue;
      const key = t.assignedDepartment.id;
      const entry = deptMap.get(key) ?? {
        departmentId: key,
        code: t.assignedDepartment.code,
        name: t.assignedDepartment.name,
        total: 0,
        completed: 0,
        overdue: 0,
        avgProgress: 0,
        progressSum: 0,
      };
      entry.total += 1;
      if (t.status === TaskStatus.COMPLETED) entry.completed += 1;
      if (computeIsOverdue(t.currentDeadline, t.status, now)) entry.overdue += 1;
      entry.progressSum += t.progressPercent;
      deptMap.set(key, entry);
    }

    const departmentPerformance = Array.from(deptMap.values()).map((d) => ({
      departmentId: d.departmentId,
      code: d.code,
      name: d.name,
      total: d.total,
      completed: d.completed,
      overdue: d.overdue,
      completionRate: d.total > 0 ? Math.round((d.completed / d.total) * 100) : 0,
      avgProgress: d.total > 0 ? Math.round(d.progressSum / d.total) : 0,
    }));

    // Lead-specific subtask summary
    let leadSummary = null;
    if (isDepartmentLead(user) || isExecutive(user)) {
      const subtaskWhere: Prisma.TaskSubtaskWhereInput = isExecutive(user)
        ? { deletedAt: null }
        : {
            deletedAt: null,
            parentTask: { assignedDepartmentId: { in: user.ledDepartmentIds }, deletedAt: null },
          };

      const subtasks = await prisma.taskSubtask.findMany({
        where: subtaskWhere,
        include: { assignee: { select: { id: true, fullName: true } } },
      });

      const overdueSubtasks = subtasks.filter((s) => computeIsOverdue(s.currentDeadline, s.status, now));
      const pendingSubtaskSubmissions = subtasks.filter((s) => s.status === TaskStatus.SUBMITTED).length;

      const empOverdueMap = new Map<number, { userId: number; fullName: string; overdueCount: number }>();
      for (const s of overdueSubtasks) {
        const prev = empOverdueMap.get(s.assignedTo) ?? {
          userId: s.assignedTo,
          fullName: s.assignee.fullName,
          overdueCount: 0,
        };
        prev.overdueCount += 1;
        empOverdueMap.set(s.assignedTo, prev);
      }

      leadSummary = {
        totalSubtasks: subtasks.length,
        completedSubtasks: subtasks.filter((s) => s.status === TaskStatus.COMPLETED).length,
        overdueSubtasks: overdueSubtasks.length,
        pendingSubtaskSubmissions,
        employeesWithOverdueSubtasks: Array.from(empOverdueMap.values()),
      };
    }

    return {
      roleView: isExecutive(user) ? 'DIRECTOR' : isDepartmentLead(user) ? 'DEPARTMENT_LEAD' : 'EMPLOYEE',
      kpis: {
        totalTasks,
        newTasks,
        inProgressTasks,
        completedTasks,
        overdueTasks,
        awaitingApproval,
        revisionRequired,
        dueToday,
        dueSoon,
        atRiskTasks,
        pendingExtensionApprovals,
      },
      departmentPerformance,
      leadSummary,
    };
  }

  static async getPerformance(
    user: AuthUser,
    filters: {
      fromDate?: Date;
      toDate?: Date;
      departmentId?: number;
      assigneeId?: number;
      priority?: TaskPriority;
      status?: TaskStatus;
    }
  ) {
    const scopeWhere = buildTaskScopeWhere(user);
    const andConditions: Prisma.TaskWhereInput[] = [scopeWhere];

    if (filters.departmentId) andConditions.push({ assignedDepartmentId: filters.departmentId });
    if (filters.assigneeId) andConditions.push({ mainAssigneeId: filters.assigneeId });
    if (filters.priority) andConditions.push({ priority: filters.priority });
    if (filters.status) andConditions.push({ status: filters.status });
    if (filters.fromDate || filters.toDate) {
      andConditions.push({
        createdAt: {
          ...(filters.fromDate ? { gte: filters.fromDate } : {}),
          ...(filters.toDate ? { lte: filters.toDate } : {}),
        },
      });
    }

    const tasks = await prisma.task.findMany({
      where: { AND: andConditions },
      include: {
        mainAssignee: { select: { id: true, employeeCode: true, fullName: true } },
        assignedDepartment: { select: { id: true, code: true, name: true } },
        approvals: {
          where: { approvalType: { in: [ApprovalType.DEADLINE_EXTENSION, ApprovalType.SUBTASK_DEADLINE_EXCEPTION] } },
          select: { id: true, status: true },
        },
      },
    });

    const completed = tasks.filter((t) => t.status === TaskStatus.COMPLETED && t.completedAt);
    const completedOnTime = completed.filter(
      (t) => t.completedAt!.getTime() <= t.currentDeadline.getTime()
    ).length;
    const completedOverdue = completed.length - completedOnTime;

    const avgCompletionHours =
      completed.length > 0
        ? Math.round(
            (completed.reduce(
              (acc, t) => acc + Math.max(0, t.completedAt!.getTime() - t.startDate.getTime()) / (1000 * 60 * 60),
              0
            ) /
              completed.length) *
              10
          ) / 10
        : 0;

    const waitingTasksCount = tasks.filter((t) => t.status === TaskStatus.WAITING).length;
    const totalExtensions = tasks.reduce((acc, t) => acc + t.approvals.length, 0);
    const approvedExtensions = tasks.reduce(
      (acc, t) => acc + t.approvals.filter((a) => a.status === ApprovalStatus.APPROVED).length,
      0
    );

    // Fetch decline counts per employee (and map to department) for KPI reporting
    const declineRows = await prisma.taskHistory.findMany({
      where: {
        fieldName: 'declineReason',
        ...(filters.fromDate || filters.toDate
          ? {
              createdAt: {
                ...(filters.fromDate ? { gte: filters.fromDate } : {}),
                ...(filters.toDate ? { lte: filters.toDate } : {}),
              },
            }
          : {}),
      },
      select: {
        actorId: true,
        task: { select: { assignedDepartmentId: true } },
      },
    });

    const declineByUser = new Map<number, number>();
    const declineByDept = new Map<number, number>();
    for (const dr of declineRows) {
      if (dr.actorId) {
        declineByUser.set(dr.actorId, (declineByUser.get(dr.actorId) ?? 0) + 1);
      }
      if (dr.task.assignedDepartmentId) {
        declineByDept.set(
          dr.task.assignedDepartmentId,
          (declineByDept.get(dr.task.assignedDepartmentId) ?? 0) + 1
        );
      }
    }

    // Aggregate per employee
    const byEmployeeMap = new Map<
      number,
      { userId: number; employeeCode: string; fullName: string; total: number; completed: number; onTime: number; overdue: number; extensions: number; declines: number }
    >();
    const now = new Date();
    for (const t of tasks) {
      const emp = byEmployeeMap.get(t.mainAssigneeId) ?? {
        userId: t.mainAssigneeId,
        employeeCode: t.mainAssignee.employeeCode,
        fullName: t.mainAssignee.fullName,
        total: 0,
        completed: 0,
        onTime: 0,
        overdue: 0,
        extensions: 0,
        declines: declineByUser.get(t.mainAssigneeId) ?? 0,
      };
      emp.total += 1;
      emp.extensions += t.approvals.length;
      if (t.status === TaskStatus.COMPLETED && t.completedAt) {
        emp.completed += 1;
        if (t.completedAt.getTime() <= t.currentDeadline.getTime()) emp.onTime += 1;
      } else if (computeIsOverdue(t.currentDeadline, t.status, now)) {
        emp.overdue += 1;
      }
      byEmployeeMap.set(t.mainAssigneeId, emp);
    }

    // Aggregate per department
    const byDeptMap = new Map<
      number,
      { departmentId: number; code: string; name: string; total: number; completed: number; onTime: number; overdue: number; extensions: number; declines: number }
    >();
    for (const t of tasks) {
      if (!t.assignedDepartment) continue;
      const d = byDeptMap.get(t.assignedDepartment.id) ?? {
        departmentId: t.assignedDepartment.id,
        code: t.assignedDepartment.code,
        name: t.assignedDepartment.name,
        total: 0,
        completed: 0,
        onTime: 0,
        overdue: 0,
        extensions: 0,
        declines: declineByDept.get(t.assignedDepartment.id) ?? 0,
      };
      d.total += 1;
      d.extensions += t.approvals.length;
      if (t.status === TaskStatus.COMPLETED && t.completedAt) {
        d.completed += 1;
        if (t.completedAt.getTime() <= t.currentDeadline.getTime()) d.onTime += 1;
      } else if (computeIsOverdue(t.currentDeadline, t.status, now)) {
        d.overdue += 1;
      }
      byDeptMap.set(t.assignedDepartment.id, d);
    }

    return {
      summary: {
        totalTasks: tasks.length,
        completedTasks: completed.length,
        onTimeCompletionRate: completed.length > 0 ? Math.round((completedOnTime / completed.length) * 100) : 0,
        overdueCompletionRate: completed.length > 0 ? Math.round((completedOverdue / completed.length) * 100) : 0,
        avgCompletionHours,
        totalExtensions,
        approvedExtensions,
        externalDependencyWaitingCount: waitingTasksCount,
        totalDeclines: declineRows.length,
      },
      byEmployee: Array.from(byEmployeeMap.values()),
      byDepartment: Array.from(byDeptMap.values()),
    };
  }
}
