import {
  DeliveryStatus,
  NotificationChannel,
  NotificationType,
  ReminderStatus,
  ReminderType,
  TaskStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { formatVnDateTime } from '../utils/date';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { ZaloService } from '../modules/zalo/zalo.service';

export interface ProcessReminderResult {
  reminderId: number;
  outcome: 'SENT' | 'SKIPPED' | 'CANCELLED';
  reason?: string;
}

function buildReminderMessage(
  type: ReminderType,
  code: string,
  title: string,
  deadline: Date,
  status: TaskStatus
): { notifType: NotificationType; subject: string; body: string } {
  const formattedDeadline = formatVnDateTime(deadline);
  switch (type) {
    case ReminderType.ASSIGNED_IMMEDIATE:
      return {
        notifType: NotificationType.TASK_ASSIGNED,
        subject: `Nhắc việc mới: ${code}`,
        body: `Công việc "${title}" vừa được giao cho bạn (Hạn: ${formattedDeadline}). Vui lòng đăng nhập để xác nhận tiếp nhận.`,
      };
    case ReminderType.UNACCEPTED_2H:
      return {
        notifType: NotificationType.DEADLINE_APPROACHING,
        subject: `Chưa tiếp nhận sau 2 giờ làm việc: ${code}`,
        body: `Công việc "${title}" vẫn đang chờ bạn xác nhận tiếp nhận (Hạn: ${formattedDeadline}).`,
      };
    case ReminderType.BEFORE_24H:
      return {
        notifType: NotificationType.DEADLINE_APPROACHING,
        subject: `NHẮC HẠN (Còn 24 giờ): ${code}`,
        body: `Công việc "${title}" sẽ đến hạn vào ${formattedDeadline}. Trạng thái hiện tại: ${status}. Vui lòng cập nhật tiến độ.`,
      };
    case ReminderType.BEFORE_3H:
      return {
        notifType: NotificationType.DEADLINE_APPROACHING,
        subject: `KHẨN — Còn 3 giờ đến hạn: ${code}`,
        body: `Công việc "${title}" đến hạn lúc ${formattedDeadline}. Vui lòng hoàn tất và nộp kết quả đúng hạn.`,
      };
    case ReminderType.AT_DEADLINE:
      return {
        notifType: NotificationType.TASK_OVERDUE,
        subject: `ĐÃ ĐẾN HẠN HOÀN THÀNH: ${code}`,
        body: `Công việc "${title}" đã chạm mốc hạn ${formattedDeadline} nhưng chưa hoàn thành (${status}).`,
      };
    case ReminderType.OVERDUE_1D:
      return {
        notifType: NotificationType.TASK_OVERDUE,
        subject: `QUÁ HẠN 1 NGÀY: ${code}`,
        body: `Công việc "${title}" đã quá hạn 1 ngày (Hạn: ${formattedDeadline}). Vui lòng báo cáo ngay hoặc gửi yêu cầu gia hạn.`,
      };
    case ReminderType.OVERDUE_3D:
      return {
        notifType: NotificationType.TASK_OVERDUE,
        subject: `CẢNH BÁO QUÁ HẠN 3 NGÀY: ${code}`,
        body: `Công việc "${title}" đã quá hạn 3 ngày (Hạn: ${formattedDeadline}). Hệ thống đã ghi nhận cảnh báo mức độ cao.`,
      };
    default:
      return {
        notifType: NotificationType.DEADLINE_APPROACHING,
        subject: `Nhắc nhở công việc: ${code}`,
        body: `Nhắc nhở về công việc "${title}" (Hạn: ${formattedDeadline}, Trạng thái: ${status}).`,
      };
  }
}

export async function processReminderJob(reminderId: number): Promise<ProcessReminderResult> {
  const reminder = await prisma.taskReminder.findUnique({
    where: { id: reminderId },
    include: {
      task: {
        include: {
          creator: { select: { id: true, fullName: true } },
          mainAssignee: { select: { id: true, fullName: true } },
        },
      },
      subtask: {
        include: {
          assigner: { select: { id: true, fullName: true } },
          assignee: { select: { id: true, fullName: true } },
        },
      },
    },
  });

  if (!reminder) {
    return { reminderId, outcome: 'SKIPPED', reason: 'REMINDER_NOT_FOUND' };
  }

  // Idempotency guard — never send twice
  if (reminder.status !== ReminderStatus.SCHEDULED) {
    return { reminderId, outcome: 'SKIPPED', reason: `ALREADY_${reminder.status}` };
  }

  const targetStatus = reminder.subtask ? reminder.subtask.status : reminder.task.status;
  const isDeleted = reminder.subtask ? !!reminder.subtask.deletedAt : !!reminder.task.deletedAt;

  // Cancel if completed, cancelled, or deleted
  if (isDeleted || targetStatus === TaskStatus.COMPLETED || targetStatus === TaskStatus.CANCELLED) {
    await prisma.taskReminder.update({
      where: { id: reminder.id },
      data: { status: ReminderStatus.CANCELLED, cancelledAt: new Date() },
    });
    return { reminderId, outcome: 'CANCELLED', reason: `TASK_${targetStatus}` };
  }

  // Cancel UNACCEPTED_2H if already acknowledged
  if (
    reminder.reminderType === ReminderType.UNACCEPTED_2H &&
    targetStatus !== TaskStatus.PENDING_ACCEPTANCE &&
    targetStatus !== TaskStatus.NEW
  ) {
    await prisma.taskReminder.update({
      where: { id: reminder.id },
      data: { status: ReminderStatus.CANCELLED, cancelledAt: new Date() },
    });
    return { reminderId, outcome: 'CANCELLED', reason: 'ALREADY_ACCEPTED' };
  }

  const code = reminder.subtask ? reminder.subtask.subtaskCode : reminder.task.taskCode;
  const title = reminder.subtask ? reminder.subtask.title : reminder.task.title;
  const deadline = reminder.subtask ? reminder.subtask.currentDeadline : reminder.task.currentDeadline;
  const progress = reminder.subtask ? reminder.subtask.progressPercent : reminder.task.progressPercent;
  const assignerId = reminder.subtask ? reminder.subtask.assignedBy : reminder.task.createdBy;
  const assignerName = reminder.subtask ? reminder.subtask.assigner.fullName : reminder.task.creator.fullName;
  const assigneeName = reminder.subtask ? reminder.subtask.assignee.fullName : reminder.task.mainAssignee.fullName;
  const isOverdueMilestone =
    reminder.reminderType === ReminderType.AT_DEADLINE ||
    reminder.reminderType === ReminderType.OVERDUE_1D ||
    reminder.reminderType === ReminderType.OVERDUE_3D;
  const msg = buildReminderMessage(reminder.reminderType, code, title, deadline, targetStatus);

  try {
    const now = new Date();
    const formattedDeadline = formatVnDateTime(deadline);
    const shouldNotifyAssigner = isOverdueMilestone && assignerId !== reminder.targetUserId;
    const assignerOverdueSubject = `CẢNH BÁO QUÁ HẠN (VIỆC ĐÃ GIAO): ${code}`;
    const assignerOverdueBody = `Công việc "${title}" bạn giao cho ${assigneeName} đã quá hạn hoàn thành (Hạn: ${formattedDeadline}, Tiến độ hiện tại: ${progress}%). Vui lòng kiểm tra và đôn đốc nhân sự xử lý.`;

    await prisma.$transaction(async (tx) => {
      const notification = await NotificationsService.create(
        {
          userId: reminder.targetUserId,
          taskId: reminder.taskId,
          subtaskId: reminder.subtaskId,
          type: msg.notifType,
          title: msg.subject,
          body: msg.body,
          linkUrl: `/tasks/${reminder.taskId}`,
        },
        tx
      );

      if (shouldNotifyAssigner) {
        await NotificationsService.create(
          {
            userId: assignerId,
            taskId: reminder.taskId,
            subtaskId: reminder.subtaskId,
            type: NotificationType.TASK_OVERDUE,
            title: assignerOverdueSubject,
            body: assignerOverdueBody,
            linkUrl: `/tasks/${reminder.taskId}`,
          },
          tx
        );
      }

      await tx.notificationLog.create({
        data: {
          reminderId: reminder.id,
          notificationId: notification.id,
          channel: NotificationChannel.IN_APP,
          recipientUserId: reminder.targetUserId,
          providerName: 'IN_APP_ENGINE',
          payloadJson: {
            reminderType: reminder.reminderType,
            title: msg.subject,
            body: msg.body,
          },
          status: DeliveryStatus.SENT,
          attemptCount: reminder.retryCount + 1,
          sentAt: now,
        },
      });

      await tx.taskReminder.update({
        where: { id: reminder.id },
        data: {
          status: ReminderStatus.SENT,
          sentAt: now,
          retryCount: { increment: 1 },
          lastError: null,
        },
      });
    });

    // Non-blocking Zalo Bot dispatch to Assignee
    const assigneeZaloText = isOverdueMilestone
      ? `SAFCO - CẢNH BÁO QUÁ HẠN DEADLINE\n\nCông việc ${code}: "${title}" đã quá hạn hoàn thành.\nNgười giao: ${assignerName}\nHạn hoàn thành: ${formattedDeadline}\nTiến độ hiện tại: ${progress}%\n\nVui lòng khẩn trương xử lý hoặc gửi yêu cầu gia hạn trên hệ thống.`
      : `${msg.subject}\n\n${msg.body}`;

    await ZaloService.dispatchForUser({
      userId: reminder.targetUserId,
      reminderId: reminder.id,
      text: assigneeZaloText,
    });

    // When task/subtask is OVERDUE, ALSO notify the Assigner (người giao việc) via Zalo Bot!
    if (shouldNotifyAssigner) {
      await ZaloService.dispatchForUser({
        userId: assignerId,
        reminderId: reminder.id,
        text: `SAFCO - NHẮC NHỞ CÔNG VIỆC QUÁ HẠN\n\nCông việc ${code}: "${title}" bạn giao cho nhân sự ${assigneeName} đã quá hạn hoàn thành.\nHạn hoàn thành: ${formattedDeadline}\nTiến độ hiện tại: ${progress}%\n\nVui lòng đăng nhập hệ thống SAFCO Giao Việc để kiểm tra và đôn đốc.`,
      });
    }

    return { reminderId, outcome: 'SENT' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.taskReminder.update({
      where: { id: reminder.id },
      data: {
        retryCount: { increment: 1 },
        lastError: message.slice(0, 1000),
      },
    });
    throw err; // Let BullMQ retry with exponential backoff
  }
}

/**
 * Periodic reconciliation sweep: finds any SCHEDULED reminders whose scheduledAt <= now
 * that might have missed Redis enqueueing, and processes them safely.
 */
export async function reconcileDueReminders(): Promise<number> {
  const due = await prisma.taskReminder.findMany({
    where: {
      status: ReminderStatus.SCHEDULED,
      scheduledAt: { lte: new Date() },
    },
    take: 100,
    orderBy: { scheduledAt: 'asc' },
  });

  let processed = 0;
  for (const r of due) {
    try {
      await processReminderJob(r.id);
      processed += 1;
    } catch (err) {
      console.error(`[Reconcile] Failed reminder ${r.id}:`, err);
    }
  }
  return processed;
}
