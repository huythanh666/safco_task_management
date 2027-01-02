import { NotificationType, ReminderType, TaskHistoryAction, TaskPriority, TaskStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { ReminderScheduler } from '../../jobs/reminder.scheduler';
import { AuthUser } from '../../middlewares/auth';
import {
  computeDeadlineState,
  computeIsAtRisk,
  computeIsOverdue,
  formatVnDateTime,
} from '../../utils/date';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { NotificationsService } from '../notifications/notifications.service';
import { WorkloadService } from '../handovers/workload.service';
import { RealtimeHub } from '../realtime/realtime.service';
import { ZaloService } from '../zalo/zalo.service';
import { notifyManagersOfBorrowedEmployee, resolveAssignmentAndBorrow } from '../tasks/borrow.helper';
import {
  assertCanViewTask,
  canManageDepartmentTask,
  isExecutive,
} from '../tasks/task.policy';
import { TasksRepository } from '../tasks/tasks.repository';
import { SubtasksRepository } from './subtasks.repository';

function enrichSubtask<T extends { startDate: Date; currentDeadline: Date; status: TaskStatus; progressPercent: number }>(
  s: T
) {
  return {
    ...s,
    isOverdue: computeIsOverdue(s.currentDeadline, s.status),
    deadlineState: computeDeadlineState(s.currentDeadline, s.status),
    isAtRisk: computeIsAtRisk(s.startDate, s.currentDeadline, s.progressPercent, s.status),
  };
}

export class SubtasksService {
  static async listByTask(user: AuthUser, taskId: number) {
    const parent = await TasksRepository.findByIdBasic(taskId);
    if (!parent) throw new NotFoundError('Không tìm thấy công việc cha.');
    assertCanViewTask(user, parent);

    const subtasks = await SubtasksRepository.findByParentTask(taskId);
    // Employees who are neither executives nor department managers of this task only see subtasks assigned to them or if they are mainAssignee
    const canSeeAll =
      isExecutive(user) ||
      canManageDepartmentTask(user, parent) ||
      parent.mainAssigneeId === user.id ||
      parent.createdBy === user.id;

    const filtered = canSeeAll ? subtasks : subtasks.filter((s) => s.assignedTo === user.id);
    return filtered.map(enrichSubtask);
  }

  static async getById(user: AuthUser, subtaskId: number) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    const allowed =
      isExecutive(user) ||
      canManageDepartmentTask(user, subtask.parentTask) ||
      subtask.assignedTo === user.id ||
      subtask.reviewerId === user.id;

    if (!allowed) {
      throw new ForbiddenError('Bạn không có quyền truy cập công việc con này.', 'SUBTASK_ACCESS_DENIED');
    }
    return enrichSubtask(subtask);
  }

  static async create(
    user: AuthUser,
    parentTaskId: number,
    input: {
      title: string;
      description?: string | null;
      assignedTo: number;
      priority: TaskPriority;
      startDate?: Date;
      deadline: Date;
      confirmBorrow?: boolean;
    }
  ) {
    const parent = await TasksRepository.findByIdBasic(parentTaskId);
    if (!parent) throw new NotFoundError('Không tìm thấy công việc cha.');

    if (!canManageDepartmentTask(user, parent) && parent.mainAssigneeId !== user.id) {
      throw new ForbiddenError('Chỉ Trưởng phòng phụ trách hoặc Ban Giám Đốc mới được chia công việc con.');
    }

    if (parent.status === TaskStatus.COMPLETED || parent.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Không thể tạo công việc con cho công việc đã hoàn thành hoặc đã hủy.');
    }

    // Critical Business Rule: Subtask deadline MUST NOT exceed parent task deadline
    if (input.deadline.getTime() > parent.currentDeadline.getTime()) {
      throw new BadRequestError(
        `Hạn hoàn thành công việc con (${formatVnDateTime(input.deadline)}) không được vượt quá hạn của công việc cha (${formatVnDateTime(parent.currentDeadline)}).`,
        'DEADLINE_EXCEEDS_PARENT'
      );
    }

    const startDate = input.startDate ?? new Date();
    if (input.deadline.getTime() <= startDate.getTime()) {
      throw new BadRequestError('Hạn hoàn thành công việc con phải lớn hơn thời điểm bắt đầu.');
    }

    // Validate hierarchy + cross-department borrow confirmation rule
    const { targetUser: assignee, borrow } = await resolveAssignmentAndBorrow({
      actor: user,
      targetUserId: input.assignedTo,
      sourceDepartmentId: parent.assignedDepartmentId,
      confirmBorrow: input.confirmBorrow ?? false,
    });

    const subtaskId = await prisma.$transaction(async (tx) => {
      const subtaskCode = await SubtasksRepository.generateNextSubtaskCode(tx, parent.id, parent.taskCode);

      const created = await tx.taskSubtask.create({
        data: {
          parentTaskId: parent.id,
          subtaskCode,
          title: input.title,
          description: input.description ?? null,
          assignedTo: input.assignedTo,
          assignedBy: user.id,
          reviewerId: user.id,
          priority: input.priority,
          startDate,
          originalDeadline: input.deadline,
          currentDeadline: input.deadline,
          status: TaskStatus.PENDING_ACCEPTANCE,
          progressPercent: 0,
          isBorrowed: borrow.isBorrowed,
          borrowedFromDeptId: borrow.borrowedFromDeptId,
        },
      });

      // If parent task is still PENDING_ACCEPTANCE or ACCEPTED, move it to IN_PROGRESS
      if (parent.status === TaskStatus.PENDING_ACCEPTANCE || parent.status === TaskStatus.ACCEPTED) {
        await tx.task.update({
          where: { id: parent.id },
          data: {
            status: TaskStatus.IN_PROGRESS,
            ...(parent.acceptedAt ? {} : { acceptedAt: new Date() }),
            version: { increment: 1 },
          },
        });
      }

      await tx.taskHistory.create({
        data: {
          taskId: parent.id,
          subtaskId: created.id,
          actorId: user.id,
          actionType: TaskHistoryAction.SUBTASK_CREATED,
          newValue: {
            subtaskCode,
            title: input.title,
            assignedTo: input.assignedTo,
            deadline: input.deadline.toISOString(),
            isBorrowed: borrow.isBorrowed,
            borrowedFromDeptId: borrow.borrowedFromDeptId,
          },
          note: borrow.isBorrowed
            ? `[Mượn người từ ${borrow.borrowedFromDeptName}] Tạo công việc con ${subtaskCode} giao cho ${assignee.fullName}`
            : `Tạo công việc con ${subtaskCode} giao cho ${assignee.fullName}`,
        },
      });

      await NotificationsService.create(
        {
          userId: input.assignedTo,
          taskId: parent.id,
          subtaskId: created.id,
          type: NotificationType.SUBTASK_ASSIGNED,
          title: `Công việc con mới: ${subtaskCode}`,
          body: `${user.fullName} đã giao công việc con "${input.title}" (Hạn: ${formatVnDateTime(input.deadline)}).`,
        },
        tx
      );

      if (borrow.isBorrowed) {
        await notifyManagersOfBorrowedEmployee(
          {
            actor: user,
            taskId: parent.id,
            subtaskId: created.id,
            workCode: subtaskCode,
            workTitle: input.title,
            employeeName: assignee.fullName,
            borrow,
          },
          tx
        );
      }

      return created.id;
    });

    await ReminderScheduler.scheduleForTask({
      taskId: parent.id,
      subtaskId,
      targetUserId: input.assignedTo,
      assignedAt: new Date(),
      deadline: input.deadline,
    });

    const createdSub = await this.getById(user, subtaskId);
    await ZaloService.dispatchForUser({
      userId: input.assignedTo,
      text: ZaloService.formatTaskAssignedMessage({
        taskCode: createdSub.subtaskCode,
        title: createdSub.title,
        assignerName: user.fullName,
        priority: createdSub.priority,
        deadline: input.deadline,
        isSubtask: true,
      }),
    });

    if (borrow.isBorrowed) {
      await notifyManagersOfBorrowedEmployee({
        actor: user,
        taskId: parent.id,
        subtaskId,
        workCode: createdSub.subtaskCode,
        workTitle: createdSub.title,
        employeeName: assignee.fullName,
        borrow,
      });
    }

    await RealtimeHub.emitTaskEvent({
      taskId: parent.id,
      event: 'task:assigned',
      extraUserIds: [input.assignedTo],
      payload: {
        taskCode: createdSub.subtaskCode,
        taskTitle: createdSub.title,
        subtaskId: createdSub.id,
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} vừa giao công việc con ${createdSub.subtaskCode}: "${createdSub.title}"`,
      },
    });

    await WorkloadService.checkAndNotifyOverloadOnAssign({
      assigneeId: input.assignedTo,
      assignerId: user.id,
      taskId: parent.id,
      workCode: createdSub.subtaskCode,
    });

    return createdSub;
  }

  static async update(
    user: AuthUser,
    subtaskId: number,
    input: { title?: string; description?: string | null; priority?: TaskPriority; assignedTo?: number; version?: number }
  ) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (!canManageDepartmentTask(user, subtask.parentTask) && subtask.assignedBy !== user.id) {
      throw new ForbiddenError('Chỉ Trưởng phòng phụ trách hoặc Ban Giám Đốc mới được sửa công việc con.');
    }

    if (input.version && subtask.version !== input.version) {
      throw new ConflictError('Phiên bản dữ liệu đã thay đổi. Vui lòng tải lại.', 'VERSION_CONFLICT');
    }

    await prisma.$transaction(async (tx) => {
      await tx.taskSubtask.update({
        where: { id: subtaskId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.assignedTo !== undefined ? { assignedTo: input.assignedTo } : {}),
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId: subtask.parentTaskId,
          subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.SUBTASK_UPDATED,
          newValue: input,
          note: `Cập nhật công việc con ${subtask.subtaskCode}`,
        },
      });
    });

    return this.getById(user, subtaskId);
  }

  static async accept(user: AuthUser, subtaskId: number) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (subtask.assignedTo !== user.id) {
      throw new ForbiddenError('Chỉ nhân viên được giao mới có thể xác nhận tiếp nhận công việc con này.');
    }

    if (subtask.status !== TaskStatus.PENDING_ACCEPTANCE && subtask.status !== TaskStatus.NEW) {
      throw new BadRequestError('Công việc con đã được tiếp nhận hoặc xử lý trước đó.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.taskSubtask.update({
        where: { id: subtaskId },
        data: { status: TaskStatus.ACCEPTED, acceptedAt: new Date(), version: { increment: 1 } },
      });

      await tx.taskHistory.create({
        data: {
          taskId: subtask.parentTaskId,
          subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.ACCEPTED,
          oldValue: subtask.status,
          newValue: TaskStatus.ACCEPTED,
          note: `${user.fullName} đã xác nhận nhận ${subtask.subtaskCode}`,
        },
      });

      await NotificationsService.create(
        {
          userId: subtask.reviewerId,
          taskId: subtask.parentTaskId,
          subtaskId,
          type: NotificationType.TASK_ACCEPTED,
          title: `Đã tiếp nhận: ${subtask.subtaskCode}`,
          body: `${user.fullName} đã xác nhận nhận công việc con "${subtask.title}".`,
        },
        tx
      );
    });

    await ReminderScheduler.cancelReminders({
      taskId: subtask.parentTaskId,
      subtaskId,
      onlyTypes: [ReminderType.UNACCEPTED_2H],
    });

    const acceptedSub = await this.getById(user, subtaskId);

    await RealtimeHub.emitTaskEvent({
      taskId: subtask.parentTaskId,
      event: 'task:accepted',
      extraUserIds: [subtask.assignedTo, subtask.reviewerId],
      payload: {
        taskCode: acceptedSub.subtaskCode,
        taskTitle: acceptedSub.title,
        subtaskId: acceptedSub.id,
        status: acceptedSub.status,
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã tiếp nhận công việc con ${acceptedSub.subtaskCode}`,
      },
    });

    return acceptedSub;
  }

  static async updateProgress(
    user: AuthUser,
    subtaskId: number,
    input: { progressPercent: number; status?: 'IN_PROGRESS' | 'WAITING'; note?: string; version?: number }
  ) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (subtask.assignedTo !== user.id && !canManageDepartmentTask(user, subtask.parentTask)) {
      throw new ForbiddenError('Bạn không có quyền cập nhật tiến độ công việc con của người khác.');
    }

    if (subtask.status === TaskStatus.COMPLETED || subtask.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Không thể cập nhật tiến độ cho công việc con đã đóng.');
    }

    if (input.version && subtask.version !== input.version) {
      throw new ConflictError('Phiên bản dữ liệu đã thay đổi.', 'VERSION_CONFLICT');
    }

    const nextStatus = input.status ?? TaskStatus.IN_PROGRESS;

    await prisma.$transaction(async (tx) => {
      await tx.taskSubtask.update({
        where: { id: subtaskId },
        data: {
          progressPercent: input.progressPercent,
          status: nextStatus,
          ...(subtask.acceptedAt ? {} : { acceptedAt: new Date() }),
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId: subtask.parentTaskId,
          subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.PROGRESS_UPDATED,
          oldValue: { progressPercent: subtask.progressPercent, status: subtask.status },
          newValue: { progressPercent: input.progressPercent, status: nextStatus },
          note: input.note ?? `Cập nhật tiến độ ${subtask.subtaskCode} lên ${input.progressPercent}%`,
        },
      });
    });

    return this.getById(user, subtaskId);
  }

  static async submit(user: AuthUser, subtaskId: number, input: { submissionNote: string; version?: number }) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (subtask.assignedTo !== user.id) {
      throw new ForbiddenError('Chỉ nhân viên thực hiện mới được nộp kết quả công việc con này.');
    }

    if (subtask.status === TaskStatus.COMPLETED || subtask.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Công việc con đã đóng.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.taskSubtask.update({
        where: { id: subtaskId },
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
          taskId: subtask.parentTaskId,
          subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.SUBMITTED,
          oldValue: subtask.status,
          newValue: TaskStatus.SUBMITTED,
          note: input.submissionNote,
        },
      });

      await NotificationsService.create(
        {
          userId: subtask.reviewerId,
          taskId: subtask.parentTaskId,
          subtaskId,
          type: NotificationType.TASK_SUBMITTED,
          title: `Nhân viên nộp kết quả: ${subtask.subtaskCode}`,
          body: `${user.fullName} đã nộp kết quả công việc con "${subtask.title}".`,
        },
        tx
      );
    });

    await ZaloService.dispatchForUser({
      userId: subtask.reviewerId,
      text: `SAFCO - THÔNG BÁO HOÀN THÀNH CÔNG VIỆC CON\n\nNhân viên ${user.fullName} đã hoàn thành xong công việc con bạn giao.\nMã việc con: ${subtask.subtaskCode}\nNội dung: ${subtask.title}\nBáo cáo kết quả: ${input.submissionNote}\n\nVui lòng đăng nhập hệ thống để kiểm tra và nghiệm thu.`,
    });

    const submittedSub = await this.getById(user, subtaskId);

    await RealtimeHub.emitTaskEvent({
      taskId: subtask.parentTaskId,
      event: 'task:updated',
      extraUserIds: [subtask.assignedTo, subtask.reviewerId],
      payload: {
        taskCode: submittedSub.subtaskCode,
        taskTitle: submittedSub.title,
        subtaskId: submittedSub.id,
        status: submittedSub.status,
        action: 'SUBTASK_SUBMITTED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã nộp kết quả công việc con ${submittedSub.subtaskCode}`,
      },
    });

    return submittedSub;
  }

  static async approve(user: AuthUser, subtaskId: number, comment?: string) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (!canManageDepartmentTask(user, subtask.parentTask) && subtask.reviewerId !== user.id) {
      throw new ForbiddenError('Chỉ Trưởng phòng phụ trách hoặc người duyệt mới có quyền phê duyệt công việc con.');
    }

    if (subtask.status !== TaskStatus.SUBMITTED) {
      throw new BadRequestError('Chỉ có thể phê duyệt công việc con đang ở trạng thái SUBMITTED.');
    }

    // Critical Business Rule: Completing all subtasks MUST NOT automatically approve parent task!
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.taskSubtask.update({
        where: { id: subtaskId },
        data: {
          status: TaskStatus.COMPLETED,
          progressPercent: 100,
          reviewComment: comment ?? null,
          completedAt: now,
          version: { increment: 1 },
        },
      });

      await tx.taskReminder.updateMany({
        where: { subtaskId, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledAt: now },
      });

      await tx.taskHistory.create({
        data: {
          taskId: subtask.parentTaskId,
          subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.APPROVED,
          oldValue: subtask.status,
          newValue: TaskStatus.COMPLETED,
          note: comment ?? `Phê duyệt hoàn thành ${subtask.subtaskCode}`,
        },
      });

      await NotificationsService.create(
        {
          userId: subtask.assignedTo,
          taskId: subtask.parentTaskId,
          subtaskId,
          type: NotificationType.TASK_APPROVED,
          title: `Đã duyệt công việc con: ${subtask.subtaskCode}`,
          body: `${user.fullName} đã phê duyệt hoàn thành "${subtask.title}".`,
        },
        tx
      );
    });

    await ReminderScheduler.cancelReminders({ taskId: subtask.parentTaskId, subtaskId });

    // Notify assignee & original assigner via Zalo Bot when subtask is officially completed
    await ZaloService.dispatchForUser({
      userId: subtask.assignedTo,
      text: `SAFCO - ĐÃ PHÊ DUYỆT HOÀN THÀNH\n\nCông việc con ${subtask.subtaskCode}: "${subtask.title}" của bạn đã được ${user.fullName} phê duyệt hoàn thành (100%).`,
    });
    if (subtask.assignedBy !== user.id) {
      await ZaloService.dispatchForUser({
        userId: subtask.assignedBy,
        text: `SAFCO - THÔNG BÁO HOÀN THÀNH CÔNG VIỆC CON\n\nNhân viên ${subtask.assignee.fullName} đã hoàn thành xong công việc con ${subtask.subtaskCode}: "${subtask.title}" bạn giao (đã nghiệm thu 100% bởi ${user.fullName}).`,
      });
    }

    const approvedSub = await this.getById(user, subtaskId);

    await RealtimeHub.emitTaskEvent({
      taskId: subtask.parentTaskId,
      event: 'task:updated',
      extraUserIds: [subtask.assignedTo, subtask.reviewerId, subtask.assignedBy],
      payload: {
        taskCode: approvedSub.subtaskCode,
        taskTitle: approvedSub.title,
        subtaskId: approvedSub.id,
        status: approvedSub.status,
        action: 'SUBTASK_APPROVED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} đã duyệt hoàn thành công việc con ${approvedSub.subtaskCode}`,
      },
    });

    return approvedSub;
  }

  static async requestRevision(user: AuthUser, subtaskId: number, comment: string) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (!canManageDepartmentTask(user, subtask.parentTask) && subtask.reviewerId !== user.id) {
      throw new ForbiddenError('Bạn không có quyền yêu cầu chỉnh sửa công việc con này.');
    }

    if (subtask.status !== TaskStatus.SUBMITTED) {
      throw new BadRequestError('Chỉ có thể yêu cầu chỉnh sửa khi công việc con ở trạng thái SUBMITTED.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.taskSubtask.update({
        where: { id: subtaskId },
        data: {
          status: TaskStatus.REVISION_REQUIRED,
          reviewComment: comment,
          version: { increment: 1 },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId: subtask.parentTaskId,
          subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.REVISION_REQUESTED,
          oldValue: subtask.status,
          newValue: TaskStatus.REVISION_REQUIRED,
          note: comment,
        },
      });

      await NotificationsService.create(
        {
          userId: subtask.assignedTo,
          taskId: subtask.parentTaskId,
          subtaskId,
          type: NotificationType.REVISION_REQUESTED,
          title: `Yêu cầu làm lại: ${subtask.subtaskCode}`,
          body: `${user.fullName} yêu cầu chỉnh sửa "${subtask.title}": ${comment}`,
        },
        tx
      );
    });

    const revisedSub = await this.getById(user, subtaskId);

    await RealtimeHub.emitTaskEvent({
      taskId: subtask.parentTaskId,
      event: 'task:updated',
      extraUserIds: [subtask.assignedTo, subtask.reviewerId],
      payload: {
        taskCode: revisedSub.subtaskCode,
        taskTitle: revisedSub.title,
        subtaskId: revisedSub.id,
        status: revisedSub.status,
        action: 'SUBTASK_REVISION',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} yêu cầu chỉnh sửa công việc con ${revisedSub.subtaskCode}`,
      },
    });

    return revisedSub;
  }
}
