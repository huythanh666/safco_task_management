import {
  ApprovalStatus,
  ApprovalType,
  NotificationType,
  Prisma,
  TaskHistoryAction,
  TaskStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { ReminderScheduler } from '../../jobs/reminder.scheduler';
import { AuthUser } from '../../middlewares/auth';
import { formatVnDateTime } from '../../utils/date';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { NotificationsService } from '../notifications/notifications.service';
import { SubtasksRepository } from '../subtasks/subtasks.repository';
import { canWorkOnTask, isExecutive } from '../tasks/task.policy';
import { TasksRepository } from '../tasks/tasks.repository';

export class ApprovalsService {
  static async list(user: AuthUser, params: { status?: ApprovalStatus; scope?: 'to_review' | 'requested' | 'all' }) {
    const where: Prisma.TaskApprovalWhereInput = {};
    if (params.status) where.status = params.status;

    if (params.scope === 'to_review') {
      where.reviewerId = user.id;
    } else if (params.scope === 'requested') {
      where.requestedBy = user.id;
    } else if (!isExecutive(user)) {
      where.OR = [{ reviewerId: user.id }, { requestedBy: user.id }];
    }

    return prisma.taskApproval.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        task: { select: { id: true, taskCode: true, title: true, currentDeadline: true, status: true } },
        subtask: { select: { id: true, subtaskCode: true, title: true, currentDeadline: true, status: true } },
        requester: { select: { id: true, employeeCode: true, fullName: true } },
        reviewer: { select: { id: true, employeeCode: true, fullName: true } },
        escalatedParentApproval: { select: { id: true, status: true, requestedDeadline: true } },
      },
    });
  }

  static async requestTaskExtension(
    user: AuthUser,
    taskId: number,
    input: { requestedDeadline: Date; reason: string }
  ) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');

    if (!canWorkOnTask(user, task)) {
      throw new ForbiddenError('Chỉ người phụ trách hoặc Trưởng phòng thực hiện mới được xin gia hạn.');
    }

    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Không thể gia hạn công việc đã hoàn thành hoặc đã hủy.');
    }

    if (input.requestedDeadline.getTime() <= task.currentDeadline.getTime()) {
      throw new BadRequestError('Hạn gia hạn mới phải lớn hơn hạn hiện tại.');
    }

    const approval = await prisma.$transaction(async (tx) => {
      const created = await tx.taskApproval.create({
        data: {
          taskId: task.id,
          approvalType: ApprovalType.DEADLINE_EXTENSION,
          requestedBy: user.id,
          reviewerId: task.createdBy, // Director / task creator approves parent extension
          status: ApprovalStatus.PENDING,
          previousDeadline: task.currentDeadline,
          requestedDeadline: input.requestedDeadline,
          reason: input.reason,
        },
        include: {
          requester: { select: { id: true, fullName: true } },
          reviewer: { select: { id: true, fullName: true } },
        },
      });

      await NotificationsService.create(
        {
          userId: task.createdBy,
          taskId: task.id,
          type: NotificationType.DEADLINE_EXTENSION_REQUESTED,
          title: `Yêu cầu gia hạn: ${task.taskCode}`,
          body: `${user.fullName} xin gia hạn "${task.title}" đến ${formatVnDateTime(input.requestedDeadline)}. Lý do: ${input.reason}`,
        },
        tx
      );

      return created;
    });

    return approval;
  }

  static async requestSubtaskExtension(
    user: AuthUser,
    subtaskId: number,
    input: { requestedDeadline: Date; reason: string }
  ) {
    const subtask = await SubtasksRepository.findById(subtaskId);
    if (!subtask) throw new NotFoundError('Không tìm thấy công việc con.');

    if (subtask.assignedTo !== user.id && subtask.reviewerId !== user.id && !isExecutive(user)) {
      throw new ForbiddenError('Bạn không có quyền gửi yêu cầu gia hạn cho công việc con này.');
    }

    if (subtask.status === TaskStatus.COMPLETED || subtask.status === TaskStatus.CANCELLED) {
      throw new BadRequestError('Công việc con đã đóng.');
    }

    if (input.requestedDeadline.getTime() <= subtask.currentDeadline.getTime()) {
      throw new BadRequestError('Hạn gia hạn mới phải lớn hơn hạn hiện tại của công việc con.');
    }

    const exceedsParent = input.requestedDeadline.getTime() > subtask.parentTask.currentDeadline.getTime();

    const result = await prisma.$transaction(async (tx) => {
      let escalatedParentApprovalId: number | null = null;

      // Business rule: If subtask extension exceeds parent deadline, escalate to Director for parent task extension!
      if (exceedsParent) {
        const parentApproval = await tx.taskApproval.create({
          data: {
            taskId: subtask.parentTaskId,
            approvalType: ApprovalType.DEADLINE_EXTENSION,
            requestedBy: user.id,
            reviewerId: subtask.parentTask.createdBy,
            status: ApprovalStatus.PENDING,
            previousDeadline: subtask.parentTask.currentDeadline,
            requestedDeadline: input.requestedDeadline,
            reason: `[Leo thang từ ${subtask.subtaskCode}] ${input.reason}`,
          },
        });
        escalatedParentApprovalId = parentApproval.id;

        await NotificationsService.create(
          {
            userId: subtask.parentTask.createdBy,
            taskId: subtask.parentTaskId,
            subtaskId: subtask.id,
            type: NotificationType.DEADLINE_EXTENSION_REQUESTED,
            title: `Leo thang gia hạn công việc cha: ${subtask.parentTask.taskCode}`,
            body: `Yêu cầu gia hạn công việc con ${subtask.subtaskCode} vượt quá hạn công việc cha (${formatVnDateTime(input.requestedDeadline)}). Cần Giám đốc phê duyệt.`,
          },
          tx
        );
      }

      const subtaskApproval = await tx.taskApproval.create({
        data: {
          taskId: subtask.parentTaskId,
          subtaskId: subtask.id,
          approvalType: exceedsParent
            ? ApprovalType.SUBTASK_DEADLINE_EXCEPTION
            : ApprovalType.DEADLINE_EXTENSION,
          requestedBy: user.id,
          reviewerId: subtask.reviewerId,
          status: ApprovalStatus.PENDING,
          previousDeadline: subtask.currentDeadline,
          requestedDeadline: input.requestedDeadline,
          reason: input.reason,
          escalatedParentApprovalId,
        },
        include: {
          escalatedParentApproval: true,
        },
      });

      await NotificationsService.create(
        {
          userId: subtask.reviewerId,
          taskId: subtask.parentTaskId,
          subtaskId: subtask.id,
          type: NotificationType.DEADLINE_EXTENSION_REQUESTED,
          title: `Xin gia hạn công việc con: ${subtask.subtaskCode}`,
          body: `${user.fullName} xin gia hạn "${subtask.title}" đến ${formatVnDateTime(input.requestedDeadline)}.`,
        },
        tx
      );

      return { ...subtaskApproval, escalatedToDirector: exceedsParent };
    });

    return result;
  }

  static async approve(user: AuthUser, approvalId: number, reviewerComment?: string) {
    const approval = await prisma.taskApproval.findUnique({
      where: { id: approvalId },
      include: {
        task: true,
        subtask: true,
        escalatedParentApproval: true,
      },
    });
    if (!approval) throw new NotFoundError('Không tìm thấy yêu cầu phê duyệt.');
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new BadRequestError('Yêu cầu này đã được xử lý trước đó.');
    }

    if (approval.reviewerId !== user.id && !isExecutive(user)) {
      throw new ForbiddenError('Bạn không phải người có thẩm quyền phê duyệt yêu cầu này.');
    }

    // If this subtask approval was escalated to parent task approval, ensure parent was approved first
    if (
      approval.subtaskId &&
      approval.escalatedParentApproval &&
      approval.escalatedParentApproval.status !== ApprovalStatus.APPROVED
    ) {
      throw new BadRequestError(
        'Yêu cầu gia hạn này vượt hạn công việc cha và đang chờ Giám đốc phê duyệt công việc cha trước.',
        'WAITING_PARENT_ESCALATION'
      );
    }

    const newDeadline = approval.requestedDeadline;
    if (!newDeadline) {
      throw new BadRequestError('Yêu cầu không có hạn hoàn thành mới hợp lệ.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const now = new Date();

      const decided = await tx.taskApproval.update({
        where: { id: approvalId },
        data: {
          status: ApprovalStatus.APPROVED,
          reviewerId: user.id,
          reviewerComment: reviewerComment ?? null,
          decidedAt: now,
        },
      });

      if (approval.subtaskId && approval.subtask) {
        // Double-check against current parent deadline
        if (newDeadline.getTime() > approval.task.currentDeadline.getTime()) {
          throw new BadRequestError(
            'Hạn mới của công việc con vẫn vượt quá hạn hiện tại của công việc cha.',
            'DEADLINE_EXCEEDS_PARENT'
          );
        }

        // Preserve originalDeadline, update ONLY currentDeadline
        await tx.taskSubtask.update({
          where: { id: approval.subtaskId },
          data: { currentDeadline: newDeadline, version: { increment: 1 } },
        });

        await tx.taskReminder.updateMany({
          where: { subtaskId: approval.subtaskId, status: 'SCHEDULED' },
          data: { status: 'CANCELLED', cancelledAt: now },
        });

        await tx.taskHistory.create({
          data: {
            taskId: approval.taskId,
            subtaskId: approval.subtaskId,
            actorId: user.id,
            actionType: TaskHistoryAction.DEADLINE_CHANGED,
            fieldName: 'currentDeadline',
            oldValue: approval.previousDeadline?.toISOString() ?? Prisma.JsonNull,
            newValue: newDeadline.toISOString(),
            note: `Duyệt gia hạn công việc con. Lý do: ${approval.reason ?? ''}`,
          },
        });
      } else {
        // Parent task deadline extension — preserve originalDeadline!
        await tx.task.update({
          where: { id: approval.taskId },
          data: { currentDeadline: newDeadline, version: { increment: 1 } },
        });

        await tx.taskReminder.updateMany({
          where: { taskId: approval.taskId, subtaskId: null, status: 'SCHEDULED' },
          data: { status: 'CANCELLED', cancelledAt: now },
        });

        await tx.taskHistory.create({
          data: {
            taskId: approval.taskId,
            actorId: user.id,
            actionType: TaskHistoryAction.DEADLINE_CHANGED,
            fieldName: 'currentDeadline',
            oldValue: approval.previousDeadline?.toISOString() ?? Prisma.JsonNull,
            newValue: newDeadline.toISOString(),
            note: `Duyệt gia hạn công việc cha đến ${formatVnDateTime(newDeadline)}. Lý do: ${approval.reason ?? ''}`,
          },
        });
      }

      await NotificationsService.create(
        {
          userId: approval.requestedBy,
          taskId: approval.taskId,
          subtaskId: approval.subtaskId,
          type: NotificationType.DEADLINE_EXTENSION_APPROVED,
          title: `Đã duyệt gia hạn: ${approval.subtask?.subtaskCode ?? approval.task.taskCode}`,
          body: `${user.fullName} đã phê duyệt gia hạn đến ${formatVnDateTime(newDeadline)}.`,
        },
        tx
      );

      return decided;
    });

    await ReminderScheduler.rescheduleOnDeadlineChange({
      taskId: approval.taskId,
      subtaskId: approval.subtaskId,
      targetUserId: approval.subtask ? approval.subtask.assignedTo : approval.task.mainAssigneeId,
      newDeadline,
    });

    return updated;
  }

  static async reject(user: AuthUser, approvalId: number, reviewerComment: string) {
    const approval = await prisma.taskApproval.findUnique({
      where: { id: approvalId },
      include: { task: true, subtask: true },
    });
    if (!approval) throw new NotFoundError('Không tìm thấy yêu cầu phê duyệt.');
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new BadRequestError('Yêu cầu này đã được xử lý trước đó.');
    }
    if (approval.reviewerId !== user.id && !isExecutive(user)) {
      throw new ForbiddenError('Bạn không có quyền từ chối yêu cầu này.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const decided = await tx.taskApproval.update({
        where: { id: approvalId },
        data: {
          status: ApprovalStatus.REJECTED,
          reviewerId: user.id,
          reviewerComment,
          decidedAt: new Date(),
        },
      });

      await NotificationsService.create(
        {
          userId: approval.requestedBy,
          taskId: approval.taskId,
          subtaskId: approval.subtaskId,
          type: NotificationType.DEADLINE_EXTENSION_REJECTED,
          title: `Từ chối gia hạn: ${approval.subtask?.subtaskCode ?? approval.task.taskCode}`,
          body: `${user.fullName} đã từ chối yêu cầu gia hạn. Lý do: ${reviewerComment}`,
        },
        tx
      );

      return decided;
    });

    return updated;
  }
}
