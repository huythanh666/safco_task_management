import {
  AssignmentType,
  NotificationType,
  Prisma,
  ReminderType,
  TaskAssigneeRole,
  TaskHistoryAction,
  TaskPriority,
  TaskStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { ReminderScheduler } from '../../jobs/reminder.scheduler';
import { AuthUser } from '../../middlewares/auth';
import {
  computeDeadlineState,
  computeIsAtRisk,
  computeIsOverdue,
  formatVnDateTime,
  getVnDayBoundsUtc,
} from '../../utils/date';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';
import { FileReviewService } from '../files/fileReview.service';
import { WorkloadService } from '../handovers/workload.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeHub } from '../realtime/realtime.service';
import { ZaloService } from '../zalo/zalo.service';
import {
  CrossDeptBorrowResolution,
  notifyManagersOfBorrowedEmployee,
  resolveAssignmentAndBorrow,
} from './borrow.helper';
import { RecurringTaskService, TaskRecurrenceRule } from './recurring.service';
import { TaskChecklistService } from './checklist.service';
import {
  assertCanViewTask,
  buildTaskScopeWhere,
  canApproveParentTask,
  canWorkOnTask,
  isExecutive,
} from './task.policy';
import { TasksRepository } from './tasks.repository';

function enrichTask<T extends { startDate: Date; currentDeadline: Date; status: TaskStatus; progressPercent: number }>(
  task: T
) {
  return {
    ...task,
    isOverdue: computeIsOverdue(task.currentDeadline, task.status),
    deadlineState: computeDeadlineState(task.currentDeadline, task.status),
    isAtRisk: computeIsAtRisk(task.startDate, task.currentDeadline, task.progressPercent, task.status),
  };
}

const DECLINE_WINDOW_DAYS = 30;
const DECLINE_ESCALATION_THRESHOLD = 3;

async function getRecentDeclineStats(userId: number) {
  const since = new Date(Date.now() - DECLINE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.taskHistory.findMany({
    where: {
      actorId: userId,
      fieldName: 'declineReason',
      createdAt: { gte: since },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      taskId: true,
      note: true,
      createdAt: true,
      task: { select: { taskCode: true, title: true } },
    },
  });
  return {
    count: rows.length,
    windowDays: DECLINE_WINDOW_DAYS,
    threshold: DECLINE_ESCALATION_THRESHOLD,
    recentDeclines: rows.map((r) => ({
      taskId: r.taskId,
      taskCode: r.task.taskCode,
      taskTitle: r.task.title,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export class TasksService {
  static async list(
    user: AuthUser,
    filters: {
      page: number;
      limit: number;
      status?: TaskStatus;
      priority?: TaskPriority;
      assignmentType?: AssignmentType;
      departmentId?: number;
      assigneeId?: number;
      deadlineState?: 'DUE_TODAY' | 'DUE_24H' | 'DUE_3D' | 'OVERDUE' | 'AT_RISK';
      fromDate?: string;
      toDate?: string;
      search?: string;
      sortBy: 'createdAt' | 'currentDeadline' | 'priority' | 'progressPercent' | 'updatedAt';
      sortOrder: 'asc' | 'desc';
    }
  ) {
    const scopeWhere = buildTaskScopeWhere(user);
    const andConditions: Prisma.TaskWhereInput[] = [scopeWhere];

    if (filters.status) andConditions.push({ status: filters.status });
    if (filters.priority) andConditions.push({ priority: filters.priority });
    if (filters.assignmentType) andConditions.push({ assignmentType: filters.assignmentType });
    if (filters.departmentId) andConditions.push({ assignedDepartmentId: filters.departmentId });
    if (filters.assigneeId) {
      andConditions.push({
        OR: [
          { mainAssigneeId: filters.assigneeId },
          { assignees: { some: { userId: filters.assigneeId } } },
        ],
      });
    }
    if (filters.search) {
      andConditions.push({
        OR: [
          { title: { contains: filters.search } },
          { taskCode: { contains: filters.search } },
          { description: { contains: filters.search } },
        ],
      });
    }
    if (filters.fromDate || filters.toDate) {
      andConditions.push({
        currentDeadline: {
          ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
          ...(filters.toDate ? { lte: new Date(filters.toDate) } : {}),
        },
      });
    }

    const now = new Date();
    const activeStatuses: TaskStatus[] = [
      TaskStatus.NEW,
      TaskStatus.PENDING_ACCEPTANCE,
      TaskStatus.ACCEPTED,
      TaskStatus.IN_PROGRESS,
      TaskStatus.WAITING,
      TaskStatus.SUBMITTED,
      TaskStatus.REVISION_REQUIRED,
    ];

    if (filters.deadlineState === 'OVERDUE') {
      andConditions.push({ status: { in: activeStatuses }, currentDeadline: { lt: now } });
    } else if (filters.deadlineState === 'DUE_TODAY') {
      const { startUtc, endUtc } = getVnDayBoundsUtc(now);
      andConditions.push({ status: { in: activeStatuses }, currentDeadline: { gte: startUtc, lte: endUtc } });
    } else if (filters.deadlineState === 'DUE_24H') {
      andConditions.push({
        status: { in: activeStatuses },
        currentDeadline: { gte: now, lte: new Date(now.getTime() + 24 * 60 * 60 * 1000) },
      });
    } else if (filters.deadlineState === 'DUE_3D') {
      andConditions.push({
        status: { in: activeStatuses },
        currentDeadline: { gte: now, lte: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) },
      });
    }

    const where: Prisma.TaskWhereInput = { AND: andConditions };
    const [items, total] = await TasksRepository.findMany(
      where,
      { [filters.sortBy]: filters.sortOrder },
      (filters.page - 1) * filters.limit,
      filters.limit
    );

    const recurrenceMap = await RecurringTaskService.getRuleMapForTaskIds(items.map((t) => t.id));
    let enriched = items.map((t) => ({
      ...enrichTask(t),
      recurrence: recurrenceMap.get(t.id) ?? null,
    }));
    if (filters.deadlineState === 'AT_RISK') {
      enriched = enriched.filter((t) => t.isAtRisk);
    }

    return { items: enriched, total: filters.deadlineState === 'AT_RISK' ? enriched.length : total };
  }

  static async getById(user: AuthUser, taskId: number) {
    const task = await TasksRepository.findByIdDetailed(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    const [recurrence, fileReviewMap, viewerDeclines, assigneeDeclines, checklist] = await Promise.all([
      RecurringTaskService.getRule(taskId),
      FileReviewService.getReviewMapForFileIds(task.files.map((f) => f.id)),
      getRecentDeclineStats(user.id),
      task.mainAssigneeId === user.id ? Promise.resolve(null) : getRecentDeclineStats(task.mainAssigneeId),
      TaskChecklistService.getItems(taskId),
    ]);

    const enrichedSubtasks = task.subtasks.map((s) => ({
      ...s,
      isOverdue: computeIsOverdue(s.currentDeadline, s.status),
      deadlineState: computeDeadlineState(s.currentDeadline, s.status),
      isAtRisk: computeIsAtRisk(s.startDate, s.currentDeadline, s.progressPercent, s.status),
    }));

    const enrichedFiles = task.files.map((f) => ({
      ...f,
      review: fileReviewMap.get(f.id) ?? null,
    }));

    return {
      ...enrichTask(task),
      recurrence,
      files: enrichedFiles,
      subtasks: enrichedSubtasks,
      checklist,
      viewerDeclineStats: {
        recentDeclineCount: viewerDeclines.count,
        windowDays: viewerDeclines.windowDays,
        threshold: viewerDeclines.threshold,
        willEscalateOnNextDecline: viewerDeclines.count + 1 >= viewerDeclines.threshold,
      },
      assigneeDeclineCount30d: assigneeDeclines ? assigneeDeclines.count : viewerDeclines.count,
    };
  }

  static async create(
    user: AuthUser,
    input: {
      title: string;
      description?: string | null;
      assignmentType: AssignmentType;
      assignedDepartmentId?: number | null;
      mainAssigneeId?: number | null;
      collaboratorIds: number[];
      priority: TaskPriority;
      startDate?: Date;
      deadline: Date;
      confirmBorrow?: boolean;
      recurrence?: {
        type: 'ONE_TIME' | 'WEEKLY';
        weekdays?: number[];
        endDate?: string | null;
      };
    },
    requestId?: string
  ) {
    let resolvedMainAssigneeId: number;
    let resolvedDepartmentId: number | null = input.assignedDepartmentId ?? null;
    let deptNotifyManagerIds: number[] = [];
    let borrowInfo: CrossDeptBorrowResolution | null = null;
    let targetEmployeeName = '';

    if (input.assignmentType === AssignmentType.DEPARTMENT) {
      const dept = await prisma.department.findFirst({
        where: { id: input.assignedDepartmentId!, deletedAt: null, isActive: true },
        include: {
          members: {
            where: { user: { deletedAt: null, status: 'ACTIVE', hierarchyLevel: 'S' } },
            select: { userId: true },
          },
        },
      });
      if (!dept) throw new BadRequestError('Phòng ban phụ trách không tồn tại hoặc đã ngừng hoạt động.');
      if (dept.code === 'BGD') {
        throw new BadRequestError('Không thể giao công việc phòng ban cho Ban Giám Đốc.');
      }
      if (!dept.leadUserId) {
        throw new BadRequestError('Phòng ban chưa có Trưởng phòng phụ trách. Vui lòng gán Trưởng phòng trước.');
      }
      resolvedMainAssigneeId = dept.leadUserId;
      resolvedDepartmentId = dept.id;
      deptNotifyManagerIds = Array.from(
        new Set([dept.leadUserId, ...dept.members.map((m) => m.userId)])
      );
    } else {
      const resolved = await resolveAssignmentAndBorrow({
        actor: user,
        targetUserId: input.mainAssigneeId!,
        sourceDepartmentId: null,
        confirmBorrow: input.confirmBorrow ?? false,
      });
      resolvedMainAssigneeId = resolved.targetUser.id;
      targetEmployeeName = resolved.targetUser.fullName;
      borrowInfo = resolved.borrow;
      if (!resolvedDepartmentId && resolved.targetUser.primaryDepartmentId) {
        resolvedDepartmentId = resolved.targetUser.primaryDepartmentId;
      }
    }

    const startDate = input.startDate ?? new Date();
    const collaboratorIds = Array.from(new Set(input.collaboratorIds)).filter(
      (id) => id !== resolvedMainAssigneeId
    );

    const createdId = await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          taskCode: TasksRepository.createTempTaskCode(),
          title: input.title,
          description: input.description ?? null,
          assignmentType: input.assignmentType,
          createdBy: user.id,
          assignedDepartmentId: resolvedDepartmentId,
          mainAssigneeId: resolvedMainAssigneeId,
          priority: input.priority,
          startDate,
          originalDeadline: input.deadline,
          currentDeadline: input.deadline,
          status: TaskStatus.PENDING_ACCEPTANCE,
          progressPercent: 0,
        },
      });

      const taskCode = await TasksRepository.assignFinalTaskCode(tx, task.id);

      const assigneeRows = [
        {
          taskId: task.id,
          userId: resolvedMainAssigneeId,
          assigneeRole: TaskAssigneeRole.MAIN,
          assignedBy: user.id,
        },
        ...collaboratorIds.map((uid) => ({
          taskId: task.id,
          userId: uid,
          assigneeRole: TaskAssigneeRole.COLLABORATOR,
          assignedBy: user.id,
        })),
      ];

      await tx.taskAssignee.createMany({ data: assigneeRows, skipDuplicates: true });

      await tx.taskHistory.create({
        data: {
          taskId: task.id,
          actorId: user.id,
          actionType: TaskHistoryAction.CREATED,
          newValue: {
            taskCode,
            assignmentType: input.assignmentType,
            mainAssigneeId: resolvedMainAssigneeId,
            assignedDepartmentId: resolvedDepartmentId,
            priority: input.priority,
            deadline: input.deadline.toISOString(),
            isBorrowed: borrowInfo?.isBorrowed ?? false,
          },
          note: borrowInfo?.isBorrowed
            ? `Tạo và giao công việc ${taskCode} (Mượn nhân sự ${targetEmployeeName} từ ${borrowInfo.borrowedFromDeptName})`
            : `Tạo và giao công việc ${taskCode}`,
        },
      });

      const notifyUserIds = Array.from(
        new Set([resolvedMainAssigneeId, ...deptNotifyManagerIds, ...collaboratorIds])
      ).filter((id) => id !== user.id);

      await NotificationsService.createMany(
        notifyUserIds.map((uid) => ({
          userId: uid,
          taskId: task.id,
          type: NotificationType.TASK_ASSIGNED,
          title: `Công việc mới: ${task.taskCode}`,
          body: `${user.fullName} đã giao công việc "${task.title}" (Hạn: ${formatVnDateTime(input.deadline)}).`,
        })),
        tx
      );

      if (borrowInfo?.isBorrowed) {
        await notifyManagersOfBorrowedEmployee(
          {
            actor: user,
            taskId: task.id,
            workCode: taskCode,
            workTitle: input.title,
            employeeName: targetEmployeeName,
            borrow: borrowInfo,
          },
          tx
        );
      }

      return task.id;
    });

    await AuditService.log({
      actorId: user.id,
      action: 'TASK_CREATED',
      resourceType: 'Task',
      resourceId: createdId,
      requestId,
      metadata: { assignmentType: input.assignmentType, mainAssigneeId: resolvedMainAssigneeId },
    });

    await ReminderScheduler.scheduleForTask({
      taskId: createdId,
      targetUserId: resolvedMainAssigneeId,
      assignedAt: new Date(),
      deadline: input.deadline,
    });

    if (input.recurrence?.type === 'WEEKLY') {
      await RecurringTaskService.saveRuleForTask({
        taskId: createdId,
        actorId: user.id,
        weekdays: input.recurrence.weekdays ?? [],
        startDate,
        deadline: input.deadline,
        endDate: input.recurrence.endDate ?? null,
        snapshot: {
          title: input.title,
          description: input.description ?? null,
          assignmentType: input.assignmentType,
          assignedDepartmentId: resolvedDepartmentId,
          mainAssigneeId: resolvedMainAssigneeId,
          priority: input.priority,
          createdBy: user.id,
        },
      });
    }

    const createdTask = await this.getById(user, createdId);
    // Non-blocking Zalo Bot notification dispatch
    const isGroupTask = collaboratorIds.length > 0;
    const collabNames = createdTask.assignees
      .filter((a) => a.assigneeRole === TaskAssigneeRole.COLLABORATOR)
      .map((a) => a.user.fullName);

    const zaloRecipients = Array.from(
      new Set([resolvedMainAssigneeId, ...deptNotifyManagerIds])
    ).filter((id) => id !== user.id);

    for (const uid of zaloRecipients) {
      const leadPrefix =
        isGroupTask && uid === resolvedMainAssigneeId
          ? `SAFCO - GIAO VIỆC NHÓM (BẠN LÀ TRƯỞNG NHÓM CÔNG VIỆC)\nThành viên phối hợp: ${collabNames.join(', ')}\nBạn chịu trách nhiệm duyệt file kết quả của thành viên trước khi nộp lên cấp trên.\n\n`
          : '';
      await ZaloService.dispatchForUser({
        userId: uid,
        text:
          leadPrefix +
          ZaloService.formatTaskAssignedMessage({
            taskCode: createdTask.taskCode,
            title: createdTask.title,
            assignerName: user.fullName,
            priority: createdTask.priority,
            deadline: input.deadline,
          }),
      });
    }

    // Also notify each group collaborator via Zalo Bot
    for (const collabId of collaboratorIds) {
      if (collabId === user.id) continue;
      await ZaloService.dispatchForUser({
        userId: collabId,
        text: `SAFCO - BẠN ĐƯỢC THÊM VÀO NHÓM THỰC HIỆN CÔNG VIỆC\n\nMã việc: ${createdTask.taskCode}\nNội dung: ${createdTask.title}\nNgười giao: ${user.fullName}\nTrưởng nhóm công việc: ${createdTask.mainAssignee.fullName}\nHạn hoàn thành: ${formatVnDateTime(input.deadline)}\n\nLưu ý: File kết quả bạn gửi lên sẽ được Trưởng nhóm ${createdTask.mainAssignee.fullName} phê duyệt trước khi gửi lên cấp trên.`,
      });
    }

    if (borrowInfo?.isBorrowed) {
      await notifyManagersOfBorrowedEmployee({
        actor: user,
        taskId: createdId,
        workCode: createdTask.taskCode,
        workTitle: createdTask.title,
        employeeName: targetEmployeeName,
        borrow: borrowInfo,
      });
    }

    await RealtimeHub.emitTaskEvent({
      taskId: createdTask.id,
      event: 'task:assigned',
      payload: {
        taskCode: createdTask.taskCode,
        taskTitle: createdTask.title,
        status: createdTask.status,
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} vừa giao công việc mới ${createdTask.taskCode}: "${createdTask.title}"`,
      },
    });

    // Proactive employee overload check (>10 incomplete tasks)
    await WorkloadService.checkAndNotifyOverloadOnAssign({
      assigneeId: resolvedMainAssigneeId,
      assignerId: user.id,
      taskId: createdTask.id,
      workCode: createdTask.taskCode,
    });

    return createdTask;
  }

  static async update(
    user: AuthUser,
    taskId: number,
    input: { title?: string; description?: string | null; priority?: TaskPriority; startDate?: Date; version?: number }
  ) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!isExecutive(user) && task.createdBy !== user.id) {
      throw new ForbiddenError('Chỉ Ban Giám Đốc hoặc người giao việc mới được sửa thông tin chung của công việc.');
    }

    if (input.version && task.version !== input.version) {
      throw new ConflictError('Công việc vừa được người khác cập nhật. Vui lòng tải lại dữ liệu.', 'VERSION_CONFLICT');
    }

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.UPDATED,
          oldValue: { title: task.title, priority: task.priority },
          newValue: { title: input.title ?? task.title, priority: input.priority ?? task.priority },
          note: 'Cập nhật thông tin công việc',
        },
      });
    });

    const updatedTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: updatedTask.taskCode,
        taskTitle: updatedTask.title,
        status: updatedTask.status,
        action: 'UPDATED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} vừa cập nhật thông tin công việc ${updatedTask.taskCode}`,
      },
    });

    return updatedTask;
  }

  static async accept(user: AuthUser, taskId: number) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canWorkOnTask(user, task)) {
      throw new ForbiddenError('Chỉ người phụ trách công việc mới được xác nhận tiếp nhận.');
    }

    if (task.status !== TaskStatus.PENDING_ACCEPTANCE && task.status !== TaskStatus.NEW) {
      throw new BadRequestError(`Không thể xác nhận tiếp nhận khi công việc đang ở trạng thái ${task.status}.`);
    }

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.task.update({
        where: { id: taskId },
        data: { status: TaskStatus.ACCEPTED, acceptedAt: now, version: { increment: 1 } },
      });

      await tx.taskAssignee.updateMany({
        where: { taskId, userId: user.id },
        data: { acceptedAt: now },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.ACCEPTED,
          fieldName: 'status',
          oldValue: task.status,
          newValue: TaskStatus.ACCEPTED,
          note: `${user.fullName} đã xác nhận tiếp nhận công việc`,
        },
      });

      if (task.createdBy !== user.id) {
        await NotificationsService.create(
          {
            userId: task.createdBy,
            taskId,
            type: NotificationType.TASK_ACCEPTED,
            title: `Đã tiếp nhận: ${task.taskCode}`,
            body: `${user.fullName} đã xác nhận tiếp nhận công việc "${task.title}".`,
          },
          tx
        );
      }
    });

    await ReminderScheduler.cancelReminders({
      taskId,
      parentOnly: true,
      onlyTypes: [ReminderType.UNACCEPTED_2H],
    });

    const acceptedTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:accepted',
      payload: {
        taskCode: acceptedTask.taskCode,
        taskTitle: acceptedTask.title,
        status: acceptedTask.status,
        action: 'ACCEPTED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã xác nhận tiếp nhận công việc ${acceptedTask.taskCode}`,
      },
    });

    return acceptedTask;
  }

  static async decline(user: AuthUser, taskId: number, reason: string, confirmEscalation = false) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canWorkOnTask(user, task)) {
      throw new ForbiddenError('Chỉ nhân sự được giao việc mới có thể từ chối tiếp nhận công việc này.');
    }

    if (task.status !== TaskStatus.PENDING_ACCEPTANCE && task.status !== TaskStatus.NEW) {
      throw new BadRequestError(`Chỉ có thể từ chối nhận việc khi công việc đang ở trạng thái Chờ tiếp nhận.`);
    }

    const trimmedReason = reason.trim();

    const [declineStats, creatorUser, ceoUsers, actorWithDept] = await Promise.all([
      getRecentDeclineStats(user.id),
      prisma.user.findUnique({
        where: { id: task.createdBy },
        select: { id: true, fullName: true, employeeCode: true, hierarchyLevel: true },
      }),
      prisma.user.findMany({
        where: {
          hierarchyLevel: 'SSS',
          status: 'ACTIVE',
          deletedAt: null,
          userRoles: { none: { role: { code: 'SUPER_ADMIN' } } },
        },
        select: { id: true, fullName: true, employeeCode: true, jobTitle: true },
      }),
      prisma.user.findUnique({
        where: { id: user.id },
        select: {
          departmentMembers: {
            orderBy: { isPrimary: 'desc' },
            take: 1,
            include: { department: { select: { name: true } } },
          },
        },
      }),
    ]);

    const previousDeclineCount = declineStats.count;
    const nextDeclineCount = previousDeclineCount + 1;
    const isEscalated = nextDeclineCount >= DECLINE_ESCALATION_THRESHOLD;
    const creatorName = creatorUser?.fullName ?? 'Cấp trên giao việc';
    const actorDeptName = actorWithDept?.departmentMembers[0]?.department?.name ?? null;
    const ceoRecipients = ceoUsers.filter((c) => c.id !== user.id);
    const ceoNamesText = ceoRecipients.map((c) => c.fullName).join(', ') || 'Tổng Giám Đốc';

    // 3rd+ decline: STOP first and return 409 warning modal before recording decline!
    if (isEscalated && !confirmEscalation) {
      throw new ConflictError(
        `Cảnh báo: Bạn đã từ chối nhận việc ${previousDeclineCount} lần trong ${DECLINE_WINDOW_DAYS} ngày qua. Nếu vẫn tiếp tục từ chối lần thứ ${nextDeclineCount}, hệ thống sẽ gửi cảnh báo cho bạn, thông báo cho người giao việc (${creatorName}) và báo cáo trực tiếp lên Tổng Giám Đốc (${ceoNamesText}).`,
        'DECLINE_ESCALATION_WARNING',
        {
          previousDeclineCount,
          nextDeclineCount,
          windowDays: DECLINE_WINDOW_DAYS,
          threshold: DECLINE_ESCALATION_THRESHOLD,
          creatorName,
          ceoUsers: ceoRecipients,
          recentDeclines: declineStats.recentDeclines.slice(0, 5),
        }
      );
    }

    const declineNote = isEscalated
      ? `[TỪ CHỐI TIẾP NHẬN] [CẢNH BÁO LẦN ${nextDeclineCount} — ĐÃ BÁO CÁO TỔNG GIÁM ĐỐC] ${trimmedReason}`
      : `[TỪ CHỐI TIẾP NHẬN] ${trimmedReason}`;

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.REVISION_REQUIRED,
          submissionNote: declineNote,
          version: { increment: 1 },
        },
      });

      await tx.taskComment.create({
        data: {
          taskId,
          authorId: user.id,
          content: isEscalated
            ? `[Từ chối tiếp nhận công việc — Lần thứ ${nextDeclineCount}/${DECLINE_WINDOW_DAYS} ngày — Đã báo cáo Tổng Giám Đốc] Lý do: ${trimmedReason}`
            : `[Từ chối tiếp nhận công việc] Lý do: ${trimmedReason}`,
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.REVISION_REQUESTED,
          fieldName: 'declineReason',
          oldValue: task.status,
          newValue: {
            status: 'DECLINED',
            declinedBy: user.fullName,
            reason: trimmedReason,
            declineCount30d: nextDeclineCount,
            escalatedToCeo: isEscalated,
          },
          note: isEscalated
            ? `[CẢNH BÁO LẦN ${nextDeclineCount} — ĐÃ BÁO CÁO TỔNG GIÁM ĐỐC] ${user.fullName} từ chối tiếp nhận công việc. Lý do: ${trimmedReason}`
            : `${user.fullName} từ chối tiếp nhận công việc (Lần ${nextDeclineCount}/${DECLINE_WINDOW_DAYS} ngày). Lý do: ${trimmedReason}`,
        },
      });

      const inAppNotifs: Array<{
        userId: number;
        taskId: number;
        type: NotificationType;
        title: string;
        body: string;
      }> = [];

      if (isEscalated) {
        // 1. Cảnh báo gửi trực tiếp cho nhân sự từ chối việc
        inAppNotifs.push({
          userId: user.id,
          taskId,
          type: NotificationType.REVISION_REQUESTED,
          title: `Cảnh báo từ chối nhận việc lần thứ ${nextDeclineCount}: ${task.taskCode}`,
          body: `Bạn đã tiếp tục từ chối nhận công việc "${task.title}" lần thứ ${nextDeclineCount} trong ${DECLINE_WINDOW_DAYS} ngày qua bất chấp cảnh báo. Hệ thống đã chuyển báo cáo tới ${creatorName} và Tổng Giám Đốc (${ceoNamesText}).`,
        });

        const ceoIdSet = new Set(ceoRecipients.map((c) => c.id));

        // 2. Cảnh báo gửi cho người giao việc (nếu không phải TGĐ — TGĐ sẽ nhận bản báo cáo riêng đầy đủ hơn)
        if (task.createdBy !== user.id && !ceoIdSet.has(task.createdBy)) {
          inAppNotifs.push({
            userId: task.createdBy,
            taskId,
            type: NotificationType.REVISION_REQUESTED,
            title: `Cảnh báo từ chối lần ${nextDeclineCount}: ${task.taskCode}`,
            body: `${user.fullName} (${user.employeeCode}) vẫn tiếp tục từ chối công việc "${task.title}" lần thứ ${nextDeclineCount} trong ${DECLINE_WINDOW_DAYS} ngày bất chấp cảnh báo. Lý do: ${trimmedReason}. Báo cáo đã được gửi thẳng lên Tổng Giám Đốc.`,
          });
        }

        // 3. Báo cáo gửi thẳng lên tài khoản Tổng Giám Đốc (SSS)
        for (const ceo of ceoRecipients) {
          inAppNotifs.push({
            userId: ceo.id,
            taskId,
            type: NotificationType.REVISION_REQUESTED,
            title: `[Báo cáo Tổng Giám Đốc] ${user.fullName} từ chối nhận việc lần thứ ${nextDeclineCount}`,
            body: `Nhân sự ${user.fullName} (${user.employeeCode}${actorDeptName ? ` — ${actorDeptName}` : ''}) đã từ chối công việc ${task.taskCode} ("${task.title}", người giao: ${creatorName}) lần thứ ${nextDeclineCount} trong ${DECLINE_WINDOW_DAYS} ngày qua dù đã nhận cảnh báo. Lý do: ${trimmedReason}`,
          });
        }
      } else {
        // Lần 1 & Lần 2: báo người giao việc
        if (task.createdBy !== user.id) {
          inAppNotifs.push({
            userId: task.createdBy,
            taskId,
            type: NotificationType.REVISION_REQUESTED,
            title:
              nextDeclineCount === 2
                ? `Từ chối tiếp nhận (Lần 2/${DECLINE_WINDOW_DAYS} ngày): ${task.taskCode}`
                : `Từ chối tiếp nhận: ${task.taskCode}`,
            body: `${user.fullName} không chấp nhận công việc "${task.title}". Lý do: ${trimmedReason}`,
          });
        }

        // Lần 2: nhắc nhở sớm cho nhân viên trước khi chạm ngưỡng lần 3
        if (nextDeclineCount === DECLINE_ESCALATION_THRESHOLD - 1) {
          inAppNotifs.push({
            userId: user.id,
            taskId,
            type: NotificationType.REVISION_REQUESTED,
            title: `Nhắc nhở: Bạn đã từ chối nhận việc lần thứ ${nextDeclineCount}`,
            body: `Bạn đã từ chối nhận việc ${nextDeclineCount} lần trong ${DECLINE_WINDOW_DAYS} ngày qua (${task.taskCode}). Lưu ý: Nếu tiếp tục từ chối từ lần thứ ${DECLINE_ESCALATION_THRESHOLD} trở đi, hệ thống sẽ cảnh báo và báo cáo trực tiếp lên Tổng Giám Đốc.`,
          });
        }
      }

      if (inAppNotifs.length > 0) {
        await NotificationsService.createMany(inAppNotifs, tx);
      }
    });

    await ReminderScheduler.cancelReminders({
      taskId,
      parentOnly: true,
      onlyTypes: [ReminderType.UNACCEPTED_2H],
    });

    if (isEscalated) {
      await AuditService.log({
        actorId: user.id,
        action: 'TASK_DECLINE_ESCALATED_TO_CEO',
        resourceType: 'Task',
        resourceId: taskId,
        metadata: {
          taskCode: task.taskCode,
          creatorId: task.createdBy,
          declineCount30d: nextDeclineCount,
          reason: trimmedReason,
          notifiedCeoIds: ceoRecipients.map((c) => c.id),
        },
      });

      // Zalo 1: Cảnh báo gửi chính nhân sự từ chối
      await ZaloService.dispatchForUser({
        userId: user.id,
        text: `SAFCO - CẢNH BÁO TỪ CHỐI NHẬN VIỆC (LẦN THỨ ${nextDeclineCount})\n\nBạn đã tiếp tục từ chối công việc ${task.taskCode}: "${task.title}" lần thứ ${nextDeclineCount} trong ${DECLINE_WINDOW_DAYS} ngày qua bất chấp cảnh báo hệ thống.\nLý do: ${trimmedReason}\n\nSự việc đã được hệ thống chuyển báo cáo trực tiếp tới người giao việc (${creatorName}) và Tổng Giám Đốc (${ceoNamesText}) xem xét.`,
      });

      const ceoIdSet = new Set(ceoRecipients.map((c) => c.id));

      // Zalo 2: Thông báo cho người giao việc
      if (task.createdBy !== user.id && !ceoIdSet.has(task.createdBy)) {
        await ZaloService.dispatchForUser({
          userId: task.createdBy,
          text: `SAFCO - CẢNH BÁO NHÂN VIÊN TỪ CHỐI VIỆC LẦN THỨ ${nextDeclineCount}\n\nNhân sự ${user.fullName} (${user.employeeCode}) đã tiếp tục từ chối công việc ${task.taskCode}: "${task.title}" dù đã nhận cảnh báo lần 3 của hệ thống.\nLý do: ${trimmedReason}\n\nBáo cáo đã được hệ thống đồng thời gửi thẳng lên Tổng Giám Đốc xem xét.`,
        });
      }

      // Zalo 3: Báo cáo trực tiếp lên Tổng Giám Đốc (SSS)
      for (const ceo of ceoRecipients) {
        await ZaloService.dispatchForUser({
          userId: ceo.id,
          text: `SAFCO - BÁO CÁO TỔNG GIÁM ĐỐC: TỪ CHỐI NHẬN VIỆC NHIỀU LẦN\n\nNhân sự: ${user.fullName} (${user.employeeCode}${actorDeptName ? ` — ${actorDeptName}` : ''})\nSố lần từ chối (${DECLINE_WINDOW_DAYS} ngày): ${nextDeclineCount} lần\nCông việc: ${task.taskCode} — "${task.title}"\nNgười giao việc: ${creatorName}\nLý do từ chối: ${trimmedReason}\n\nNhân sự đã nhận cảnh báo lần 3 nhưng vẫn tiếp tục từ chối. Kính báo Tổng Giám Đốc xem xét và chỉ đạo trên hệ thống SAFCO Giao Việc.`,
        });
      }
    } else {
      if (task.createdBy !== user.id) {
        await ZaloService.dispatchForUser({
          userId: task.createdBy,
          text: `SAFCO - TỪ CHỐI TIẾP NHẬN CÔNG VIỆC${nextDeclineCount === 2 ? ` (LẦN 2/${DECLINE_WINDOW_DAYS} NGÀY)` : ''}\n\n${user.fullName} không chấp nhận công việc ${task.taskCode}: "${task.title}".\nLý do: ${trimmedReason}\n\nVui lòng đăng nhập hệ thống để trao đổi hoặc điều phối lại.`,
        });
      }

      if (nextDeclineCount === DECLINE_ESCALATION_THRESHOLD - 1) {
        await ZaloService.dispatchForUser({
          userId: user.id,
          text: `SAFCO - NHẮC NHỞ TỪ CHỐI NHẬN VIỆC (LẦN ${nextDeclineCount}/3)\n\nBạn đã từ chối nhận việc ${nextDeclineCount} lần trong ${DECLINE_WINDOW_DAYS} ngày qua (mới nhất: ${task.taskCode}).\nLưu ý: Từ lần thứ ${DECLINE_ESCALATION_THRESHOLD} trở đi, hệ thống sẽ cảnh báo và báo cáo trực tiếp lên Tổng Giám Đốc.`,
        });
      }
    }

    const declinedTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:declined',
      extraUserIds: isEscalated ? [...ceoRecipients.map((c) => c.id), task.createdBy, user.id] : [task.createdBy],
      payload: {
        taskCode: declinedTask.taskCode,
        taskTitle: declinedTask.title,
        status: declinedTask.status,
        action: isEscalated ? 'DECLINED_ESCALATED_CEO' : 'DECLINED',
        declineCount30d: nextDeclineCount,
        escalatedToCeo: isEscalated,
        actorId: user.id,
        actorName: user.fullName,
        summary: isEscalated
          ? `[BÁO CÁO TGĐ] ${user.fullName} từ chối nhận việc lần thứ ${nextDeclineCount} (${declinedTask.taskCode}): ${trimmedReason.slice(0, 80)}`
          : `${user.fullName} đã từ chối tiếp nhận ${declinedTask.taskCode}: ${trimmedReason.slice(0, 80)}`,
      },
    });

    return declinedTask;
  }

  static async redispatch(user: AuthUser, taskId: number, note?: string) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!isExecutive(user) && task.createdBy !== user.id) {
      throw new ForbiddenError('Chỉ người giao việc hoặc Ban điều hành mới được yêu cầu nhân sự tiếp nhận lại.');
    }

    if (task.status !== TaskStatus.REVISION_REQUIRED) {
      throw new BadRequestError('Chỉ có thể giao lại công việc đang ở trạng thái Từ chối tiếp nhận / Yêu cầu chỉnh sửa.');
    }

    const cleanNote = note?.trim() || 'Cấp trên yêu cầu tiếp nhận lại công việc';

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.PENDING_ACCEPTANCE,
          submissionNote: null,
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.ASSIGNED,
          fieldName: 'status',
          oldValue: task.status,
          newValue: TaskStatus.PENDING_ACCEPTANCE,
          note: `${user.fullName} giao lại công việc yêu cầu tiếp nhận: ${cleanNote}`,
        },
      });

      await NotificationsService.create(
        {
          userId: task.mainAssigneeId,
          taskId,
          type: NotificationType.TASK_ASSIGNED,
          title: `Yêu cầu tiếp nhận lại: ${task.taskCode}`,
          body: `${user.fullName} yêu cầu bạn tiếp nhận lại công việc "${task.title}": ${cleanNote}`,
        },
        tx
      );
    });

    await ZaloService.dispatchForUser({
      userId: task.mainAssigneeId,
      text: `SAFCO - YÊU CẦU TIẾP NHẬN LẠI CÔNG VIỆC\n\n${user.fullName} yêu cầu bạn tiếp nhận lại công việc ${task.taskCode}: "${task.title}".\nGhi chú: ${cleanNote}\n\nVui lòng đăng nhập hệ thống để phản hồi.`,
    });

    const redispatched = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:assigned',
      payload: {
        taskCode: redispatched.taskCode,
        taskTitle: redispatched.title,
        status: redispatched.status,
        action: 'REDISPATCHED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã giao lại công việc ${redispatched.taskCode} yêu cầu tiếp nhận`,
      },
    });

    return redispatched;
  }

  static async updateProgress(
    user: AuthUser,
    taskId: number,
    input: { progressPercent: number; status?: 'IN_PROGRESS' | 'WAITING'; note?: string; version?: number }
  ) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canWorkOnTask(user, task)) {
      throw new ForbiddenError('Bạn không có quyền cập nhật tiến độ công việc này.');
    }

    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Không thể cập nhật tiến độ cho công việc đã hoàn thành hoặc đã hủy.');
    }

    if (input.version && task.version !== input.version) {
      throw new ConflictError('Phiên bản dữ liệu đã thay đổi. Vui lòng tải lại.', 'VERSION_CONFLICT');
    }

    const nextStatus =
      input.status ??
      (task.status === TaskStatus.PENDING_ACCEPTANCE ||
      task.status === TaskStatus.NEW ||
      task.status === TaskStatus.ACCEPTED ||
      task.status === TaskStatus.REVISION_REQUIRED
        ? TaskStatus.IN_PROGRESS
        : task.status);

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: {
          progressPercent: input.progressPercent,
          status: nextStatus,
          ...(task.acceptedAt ? {} : { acceptedAt: new Date() }),
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.PROGRESS_UPDATED,
          fieldName: 'progressPercent',
          oldValue: { progressPercent: task.progressPercent, status: task.status },
          newValue: { progressPercent: input.progressPercent, status: nextStatus },
          note: input.note ?? `Cập nhật tiến độ lên ${input.progressPercent}%`,
        },
      });
    });

    const progressedTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: progressedTask.taskCode,
        taskTitle: progressedTask.title,
        status: progressedTask.status,
        progressPercent: progressedTask.progressPercent,
        action: 'PROGRESS',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} cập nhật tiến độ ${progressedTask.taskCode} lên ${progressedTask.progressPercent}%`,
      },
    });

    return progressedTask;
  }

  static async submit(user: AuthUser, taskId: number, input: { submissionNote: string; version?: number }) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canWorkOnTask(user, task)) {
      throw new ForbiddenError('Bạn không có quyền nộp kết quả công việc này.');
    }

    // Group task enforcement: ONLY the designated Task Lead (mainAssigneeId) can submit to the boss!
    const hasCollaborators = task.assignees.some((a) => a.userId !== task.mainAssigneeId);
    const isTaskLeadOrDeptLead =
      task.mainAssigneeId === user.id ||
      (task.assignmentType === AssignmentType.DEPARTMENT &&
        !!task.assignedDepartmentId &&
        user.ledDepartmentIds.includes(task.assignedDepartmentId));

    if (hasCollaborators && !isTaskLeadOrDeptLead) {
      throw new ForbiddenError(
        'Chỉ Trưởng nhóm công việc mới được nộp kết quả lên cấp trên. Thành viên phối hợp vui lòng tải tệp kết quả để Trưởng nhóm phê duyệt trước.'
      );
    }

    // Ensure no member result files are still waiting for Lead approval before submitting to boss
    const taskResultFiles = await prisma.taskFile.findMany({
      where: { taskId, fileCategory: 'RESULT', deletedAt: null },
      select: { id: true, fileName: true },
    });
    if (taskResultFiles.length > 0) {
      const reviewMap = await FileReviewService.getReviewMapForFileIds(taskResultFiles.map((f) => f.id));
      const pendingFiles = taskResultFiles.filter((f) => reviewMap.get(f.id)?.status === 'PENDING_LEAD_APPROVAL');
      if (pendingFiles.length > 0) {
        throw new BadRequestError(
          `Còn ${pendingFiles.length} tệp kết quả của thành viên đang chờ Trưởng nhóm duyệt (${pendingFiles.map((f) => f.fileName).join(', ')}). Vui lòng phê duyệt hoặc yêu cầu gửi lại trước khi nộp kết quả lên cấp trên.`
        );
      }
    }

    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Công việc đã đóng, không thể nộp kết quả.');
    }

    if (input.version && task.version !== input.version) {
      throw new ConflictError('Phiên bản dữ liệu đã thay đổi. Vui lòng tải lại.', 'VERSION_CONFLICT');
    }

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.SUBMITTED,
          progressPercent: 100,
          submissionNote: input.submissionNote,
          submittedAt: new Date(),
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.SUBMITTED,
          fieldName: 'status',
          oldValue: task.status,
          newValue: TaskStatus.SUBMITTED,
          note: input.submissionNote,
        },
      });

      await NotificationsService.create(
        {
          userId: task.createdBy,
          taskId,
          type: NotificationType.TASK_SUBMITTED,
          title: `Chờ phê duyệt: ${task.taskCode}`,
          body: `${user.fullName} đã nộp kết quả công việc "${task.title}".`,
        },
        tx
      );
    });

    await ZaloService.dispatchForUser({
      userId: task.createdBy,
      text: `SAFCO - NHÂN VIÊN ĐÃ HOÀN THÀNH CÔNG VIỆC\n\nNhân viên ${user.fullName} đã hoàn thành xong công việc bạn giao.\nMã việc: ${task.taskCode}\nNội dung: ${task.title}\nBáo cáo kết quả: ${input.submissionNote}\n\nVui lòng đăng nhập hệ thống SAFCO Giao Việc để kiểm tra và nghiệm thu.`,
    });

    const submittedTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: submittedTask.taskCode,
        taskTitle: submittedTask.title,
        status: submittedTask.status,
        action: 'SUBMITTED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã nộp kết quả hoàn thành công việc ${submittedTask.taskCode}`,
      },
    });

    return submittedTask;
  }

  static async approve(user: AuthUser, taskId: number, comment?: string) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canApproveParentTask(user, task)) {
      throw new ForbiddenError('Chỉ Ban Giám Đốc hoặc người có thẩm quyền duyệt mới được phê duyệt hoàn thành.');
    }

    if (task.status !== TaskStatus.SUBMITTED) {
      throw new BadRequestError('Chỉ có thể phê duyệt công việc đang ở trạng thái Đã nộp (SUBMITTED).');
    }

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.COMPLETED,
          progressPercent: 100,
          completedAt: now,
          version: { increment: 1 },
        },
      });

      // Cancel any pending reminders when completed
      await tx.taskReminder.updateMany({
        where: { taskId, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledAt: now },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.APPROVED,
          fieldName: 'status',
          oldValue: task.status,
          newValue: TaskStatus.COMPLETED,
          note: comment ?? 'Đã phê duyệt hoàn thành công việc',
        },
      });

      await NotificationsService.create(
        {
          userId: task.mainAssigneeId,
          taskId,
          type: NotificationType.TASK_APPROVED,
          title: `Đã phê duyệt hoàn thành: ${task.taskCode}`,
          body: `${user.fullName} đã phê duyệt hoàn thành công việc "${task.title}".`,
        },
        tx
      );
    });

    await ReminderScheduler.cancelReminders({ taskId });

    const approvedTask = await this.getById(user, taskId);

    // Notify Assigner (người giao việc) via Zalo Bot that employee's task is officially completed!
    await ZaloService.dispatchForUser({
      userId: task.createdBy,
      text: `SAFCO - THÔNG BÁO HOÀN THÀNH CÔNG VIỆC\n\nNhân viên ${approvedTask.mainAssignee.fullName} đã hoàn thành xong công việc ${approvedTask.taskCode}: "${approvedTask.title}" bạn giao.\nTrạng thái: Hoàn thành (100%)\nNgười nghiệm thu: ${user.fullName}`,
    });

    // Also confirm approval to the assignee
    if (task.mainAssigneeId !== task.createdBy) {
      await ZaloService.dispatchForUser({
        userId: task.mainAssigneeId,
        text: `SAFCO - ĐÃ PHÊ DUYỆT HOÀN THÀNH\n\nCông việc ${approvedTask.taskCode}: "${approvedTask.title}" của bạn đã được ${user.fullName} phê duyệt hoàn thành (100%).`,
      });
    }

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: approvedTask.taskCode,
        taskTitle: approvedTask.title,
        status: approvedTask.status,
        action: 'APPROVED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã phê duyệt hoàn thành công việc ${approvedTask.taskCode}`,
      },
    });

    return approvedTask;
  }

  static async updateRecurrence(
    user: AuthUser,
    taskId: number,
    input: { isActive?: boolean; weekdays?: number[]; endDate?: string | null }
  ) {
    return RecurringTaskService.updateRule(user, taskId, input);
  }

  static async spawnNextRecurringInstance(rule: TaskRecurrenceRule): Promise<{ taskId: number; taskCode: string }> {
    const startUtc = rule.nextRunAt ? new Date(rule.nextRunAt) : new Date();
    const deadlineUtc = new Date(startUtc.getTime() + Math.max(30, rule.durationMinutes) * 60 * 1000);

    const creator = await prisma.user.findUnique({
      where: { id: rule.snapshot.createdBy },
      select: { id: true, fullName: true },
    });
    const assignerName = creator?.fullName ?? 'Hệ thống SAFCO';

    let deptNotifyManagerIds: number[] = [];
    if (rule.snapshot.assignmentType === AssignmentType.DEPARTMENT && rule.snapshot.assignedDepartmentId) {
      const dept = await prisma.department.findFirst({
        where: { id: rule.snapshot.assignedDepartmentId, deletedAt: null },
        include: {
          members: {
            where: { user: { deletedAt: null, status: 'ACTIVE', hierarchyLevel: 'S' } },
            select: { userId: true },
          },
        },
      });
      if (dept) {
        deptNotifyManagerIds = Array.from(
          new Set([...(dept.leadUserId ? [dept.leadUserId] : []), ...dept.members.map((m) => m.userId)])
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          taskCode: TasksRepository.createTempTaskCode(),
          title: rule.snapshot.title,
          description: rule.snapshot.description,
          assignmentType: rule.snapshot.assignmentType,
          createdBy: rule.snapshot.createdBy,
          assignedDepartmentId: rule.snapshot.assignedDepartmentId,
          mainAssigneeId: rule.snapshot.mainAssigneeId,
          priority: rule.snapshot.priority,
          startDate: startUtc,
          originalDeadline: deadlineUtc,
          currentDeadline: deadlineUtc,
          status: TaskStatus.PENDING_ACCEPTANCE,
          progressPercent: 0,
        },
      });

      const taskCode = await TasksRepository.assignFinalTaskCode(tx, task.id);

      await tx.taskAssignee.create({
        data: {
          taskId: task.id,
          userId: rule.snapshot.mainAssigneeId,
          assigneeRole: TaskAssigneeRole.MAIN,
          assignedBy: rule.snapshot.createdBy,
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId: task.id,
          actorId: rule.snapshot.createdBy,
          actionType: TaskHistoryAction.CREATED,
          note: `Tự động khởi tạo theo lịch định kỳ hằng tuần từ công việc gốc #${rule.taskId}`,
        },
      });

      const recipients = Array.from(new Set([rule.snapshot.mainAssigneeId, ...deptNotifyManagerIds])).filter(
        (id) => id !== rule.snapshot.createdBy
      );
      await NotificationsService.createMany(
        recipients.map((uid) => ({
          userId: uid,
          taskId: task.id,
          type: NotificationType.TASK_ASSIGNED,
          title: `Công việc định kỳ hằng tuần: ${taskCode}`,
          body: `${assignerName} giao công việc định kỳ "${task.title}" (Hạn: ${formatVnDateTime(deadlineUtc)}).`,
        })),
        tx
      );

      return { id: task.id, taskCode, title: task.title, priority: task.priority, recipients };
    });

    await ReminderScheduler.scheduleForTask({
      taskId: created.id,
      targetUserId: rule.snapshot.mainAssigneeId,
      assignedAt: new Date(),
      deadline: deadlineUtc,
    });

    for (const uid of created.recipients) {
      await ZaloService.dispatchForUser({
        userId: uid,
        text: `SAFCO - CÔNG VIỆC ĐỊNH KỲ HẰNG TUẦN\n\n${ZaloService.formatTaskAssignedMessage({
          taskCode: created.taskCode,
          title: created.title,
          assignerName,
          priority: created.priority,
          deadline: deadlineUtc,
        })}`,
      });
    }

    await RecurringTaskService.markRuleTriggered(rule, startUtc);
    return { taskId: created.id, taskCode: created.taskCode };
  }

  static async triggerRecurrenceNow(user: AuthUser, taskId: number) {
    const rule = await RecurringTaskService.getRule(taskId);
    if (!rule || rule.type !== 'WEEKLY') {
      throw new NotFoundError('Công việc này không có lịch định kỳ hằng tuần.');
    }
    if (!isExecutive(user) && rule.snapshot.createdBy !== user.id) {
      throw new ForbiddenError('Chỉ người giao việc hoặc Ban điều hành mới được khởi tạo kỳ lặp tiếp theo.');
    }
    const spawned = await this.spawnNextRecurringInstance(rule);
    return this.getById(user, spawned.taskId);
  }

  static async updateTeam(
    user: AuthUser,
    taskId: number,
    input: { leadUserId: number; collaboratorIds: number[] }
  ) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!isExecutive(user) && task.createdBy !== user.id) {
      throw new ForbiddenError('Chỉ người giao việc hoặc Ban điều hành mới được điều chỉnh nhóm thực hiện và Trưởng nhóm.');
    }

    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Không thể thay đổi nhóm thực hiện cho công việc đã hoàn thành hoặc đã hủy.');
    }

    const cleanCollaborators = Array.from(new Set(input.collaboratorIds)).filter((id) => id !== input.leadUserId);
    const allMemberIds = [input.leadUserId, ...cleanCollaborators];
    const memberUsers = await prisma.user.findMany({
      where: { id: { in: allMemberIds }, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, fullName: true, hierarchyLevel: true },
    });
    if (memberUsers.length !== allMemberIds.length) {
      throw new BadRequestError('Một hoặc nhiều nhân sự được chọn không tồn tại hoặc đã bị khóa.');
    }

    const leadUser = memberUsers.find((u) => u.id === input.leadUserId)!;
    const oldMemberIds = new Set(task.assignees.map((a) => a.userId));

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: { mainAssigneeId: input.leadUserId, version: { increment: 1 } },
      });

      await tx.taskAssignee.deleteMany({ where: { taskId } });
      await tx.taskAssignee.createMany({
        data: [
          {
            taskId,
            userId: input.leadUserId,
            assigneeRole: TaskAssigneeRole.MAIN,
            assignedBy: user.id,
          },
          ...cleanCollaborators.map((uid) => ({
            taskId,
            userId: uid,
            assigneeRole: TaskAssigneeRole.COLLABORATOR,
            assignedBy: user.id,
          })),
        ],
      });

      const collabNames = memberUsers
        .filter((u) => cleanCollaborators.includes(u.id))
        .map((u) => u.fullName);

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.ASSIGNED,
          fieldName: 'team',
          newValue: { leadUserId: input.leadUserId, collaboratorIds: cleanCollaborators },
          note: `Cập nhật nhóm thực hiện — Trưởng nhóm: ${leadUser.fullName}${collabNames.length ? `; Thành viên: ${collabNames.join(', ')}` : ''}`,
        },
      });

      const newlyAdded = allMemberIds.filter((id) => !oldMemberIds.has(id) && id !== user.id);
      if (newlyAdded.length > 0) {
        await NotificationsService.createMany(
          newlyAdded.map((uid) => ({
            userId: uid,
            taskId,
            type: NotificationType.TASK_ASSIGNED,
            title: uid === input.leadUserId ? `Chỉ định Trưởng nhóm: ${task.taskCode}` : `Thêm vào nhóm thực hiện: ${task.taskCode}`,
            body:
              uid === input.leadUserId
                ? `${user.fullName} chỉ định bạn làm Trưởng nhóm công việc "${task.title}".`
                : `${user.fullName} đã thêm bạn vào nhóm thực hiện công việc "${task.title}" (Trưởng nhóm: ${leadUser.fullName}).`,
          })),
          tx
        );
      }
    });

    const updatedTeamTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      extraUserIds: Array.from(oldMemberIds),
      payload: {
        taskCode: updatedTeamTask.taskCode,
        taskTitle: updatedTeamTask.title,
        status: updatedTeamTask.status,
        action: 'TEAM_UPDATED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã cập nhật nhóm thực hiện công việc ${updatedTeamTask.taskCode}`,
      },
    });

    return updatedTeamTask;
  }

  static async requestRevision(user: AuthUser, taskId: number, comment: string) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canApproveParentTask(user, task)) {
      throw new ForbiddenError('Bạn không có quyền yêu cầu chỉnh sửa công việc này.');
    }

    if (task.status !== TaskStatus.SUBMITTED) {
      throw new BadRequestError('Chỉ có thể yêu cầu chỉnh sửa khi công việc đang ở trạng thái SUBMITTED.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.REVISION_REQUIRED,
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.REVISION_REQUESTED,
          fieldName: 'status',
          oldValue: task.status,
          newValue: TaskStatus.REVISION_REQUIRED,
          note: comment,
        },
      });

      await NotificationsService.create(
        {
          userId: task.mainAssigneeId,
          taskId,
          type: NotificationType.REVISION_REQUESTED,
          title: `Yêu cầu chỉnh sửa: ${task.taskCode}`,
          body: `${user.fullName} yêu cầu làm lại công việc "${task.title}": ${comment}`,
        },
        tx
      );
    });

    const revisedTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: revisedTask.taskCode,
        taskTitle: revisedTask.title,
        status: revisedTask.status,
        action: 'REVISION_REQUIRED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} yêu cầu chỉnh sửa công việc ${revisedTask.taskCode}`,
      },
    });

    return revisedTask;
  }

  static async cancel(user: AuthUser, taskId: number, reason: string) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!isExecutive(user) && task.createdBy !== user.id) {
      throw new ForbiddenError('Chỉ Ban Giám Đốc hoặc người giao việc mới được hủy công việc.');
    }

    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Công việc đã hoàn thành hoặc đã hủy trước đó.');
    }

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.task.update({
        where: { id: taskId },
        data: { status: TaskStatus.CANCELLED, cancelledAt: now, version: { increment: 1 } },
      });

      await tx.taskReminder.updateMany({
        where: { taskId, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledAt: now },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          actorId: user.id,
          actionType: TaskHistoryAction.CANCELLED,
          fieldName: 'status',
          oldValue: task.status,
          newValue: TaskStatus.CANCELLED,
          note: reason,
        },
      });
    });

    await ReminderScheduler.cancelReminders({ taskId });

    const cancelledTask = await this.getById(user, taskId);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: cancelledTask.taskCode,
        taskTitle: cancelledTask.title,
        status: cancelledTask.status,
        action: 'CANCELLED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã hủy công việc ${cancelledTask.taskCode}`,
      },
    });

    return cancelledTask;
  }

  static async getHistory(user: AuthUser, taskId: number) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    return prisma.taskHistory.findMany({
      where: { taskId },
      orderBy: { createdAt: 'desc' },
      include: {
        actor: { select: { id: true, employeeCode: true, fullName: true, email: true } },
      },
    });
  }

  static async getCalendar(user: AuthUser, fromDate?: string, toDate?: string) {
    const scopeWhere = buildTaskScopeWhere(user);
    const where: Prisma.TaskWhereInput = {
      AND: [
        scopeWhere,
        ...(fromDate || toDate
          ? [
              {
                currentDeadline: {
                  ...(fromDate ? { gte: new Date(fromDate) } : {}),
                  ...(toDate ? { lte: new Date(toDate) } : {}),
                },
              },
            ]
          : []),
      ],
    };

    const tasks = await prisma.task.findMany({
      where,
      select: {
        id: true,
        taskCode: true,
        title: true,
        priority: true,
        status: true,
        startDate: true,
        currentDeadline: true,
        progressPercent: true,
        mainAssignee: { select: { id: true, fullName: true } },
        assignedDepartment: { select: { id: true, name: true } },
      },
      orderBy: { currentDeadline: 'asc' },
    });

    return tasks.map(enrichTask);
  }

  static async getKanban(user: AuthUser, departmentId?: number) {
    const scopeWhere = buildTaskScopeWhere(user);
    const where: Prisma.TaskWhereInput = {
      AND: [scopeWhere, ...(departmentId ? [{ assignedDepartmentId: departmentId }] : [])],
    };

    const tasks = await prisma.task.findMany({
      where,
      include: {
        mainAssignee: { select: { id: true, fullName: true, avatarUrl: true } },
        assignedDepartment: { select: { id: true, code: true, name: true } },
        _count: { select: { subtasks: { where: { deletedAt: null } }, files: { where: { deletedAt: null } } } },
      },
      orderBy: [{ priority: 'desc' }, { currentDeadline: 'asc' }],
    });

    const columns: Record<TaskStatus, ReturnType<typeof enrichTask>[]> = {
      NEW: [],
      PENDING_ACCEPTANCE: [],
      ACCEPTED: [],
      IN_PROGRESS: [],
      WAITING: [],
      SUBMITTED: [],
      REVISION_REQUIRED: [],
      COMPLETED: [],
      CANCELLED: [],
    };

    for (const t of tasks) {
      columns[t.status].push(enrichTask(t));
    }
    return columns;
  }

  static async kanbanMove(user: AuthUser, taskId: number, targetStatus: TaskStatus, note?: string) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    if (task.status === targetStatus) return this.getById(user, taskId);

    switch (targetStatus) {
      case TaskStatus.ACCEPTED:
        return this.accept(user, taskId);
      case TaskStatus.IN_PROGRESS:
        return this.updateProgress(user, taskId, {
          progressPercent: Math.max(task.progressPercent, 10),
          status: 'IN_PROGRESS',
          note: note || 'Chuyển sang Đang thực hiện từ Bảng Kanban',
        });
      case TaskStatus.WAITING:
        return this.updateProgress(user, taskId, {
          progressPercent: task.progressPercent,
          status: 'WAITING',
          note: note || 'Chuyển sang Đang chờ phụ thuộc từ Bảng Kanban',
        });
      case TaskStatus.SUBMITTED:
        return this.submit(user, taskId, {
          submissionNote: note?.trim() || 'Đã hoàn thành và nộp kết quả từ Bảng Kanban',
        });
      case TaskStatus.COMPLETED:
        return this.approve(user, taskId, note || 'Phê duyệt hoàn thành từ Bảng Kanban');
      case TaskStatus.REVISION_REQUIRED:
        return this.requestRevision(user, taskId, note?.trim() || 'Yêu cầu chỉnh sửa lại từ Bảng Kanban');
      case TaskStatus.PENDING_ACCEPTANCE:
        return this.redispatch(user, taskId, note || 'Chuyển lại Chờ tiếp nhận từ Bảng Kanban');
      default:
        throw new BadRequestError(`Không hỗ trợ kéo thẻ trực tiếp sang trạng thái ${targetStatus}.`);
    }
  }
}
