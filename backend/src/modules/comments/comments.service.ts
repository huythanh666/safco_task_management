import { NotificationType, TaskHistoryAction } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeHub } from '../realtime/realtime.service';
import { assertCanViewTask, isExecutive } from '../tasks/task.policy';
import { TasksRepository } from '../tasks/tasks.repository';
import { ZaloService } from '../zalo/zalo.service';

export class CommentsService {
  static async listByTask(user: AuthUser, taskId: number, subtaskId?: number) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    return prisma.taskComment.findMany({
      where: {
        taskId,
        ...(subtaskId ? { subtaskId } : {}),
        parentCommentId: null,
        deletedAt: null,
      },
      orderBy: { createdAt: 'asc' },
      include: {
        author: { select: { id: true, employeeCode: true, fullName: true, avatarUrl: true } },
        attachments: { where: { deletedAt: null } },
        replies: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          include: {
            author: { select: { id: true, employeeCode: true, fullName: true, avatarUrl: true } },
            attachments: { where: { deletedAt: null } },
          },
        },
      },
    });
  }

  static async create(
    user: AuthUser,
    taskId: number,
    input: {
      subtaskId?: number | null;
      parentCommentId?: number | null;
      content: string;
      mentionedUserIds: number[];
    }
  ) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    const mentionedIds = Array.from(new Set(input.mentionedUserIds)).filter((id) => id !== user.id);

    const created = await prisma.$transaction(async (tx) => {
      const comment = await tx.taskComment.create({
        data: {
          taskId,
          subtaskId: input.subtaskId ?? null,
          parentCommentId: input.parentCommentId ?? null,
          authorId: user.id,
          content: input.content,
          mentionedUserIds: mentionedIds,
        },
        include: {
          author: { select: { id: true, employeeCode: true, fullName: true, avatarUrl: true } },
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId,
          subtaskId: input.subtaskId ?? null,
          actorId: user.id,
          actionType: TaskHistoryAction.COMMENTED,
          note: input.content.slice(0, 200),
        },
      });

      const recipients = new Set<number>([
        ...mentionedIds,
        task.mainAssigneeId,
        task.createdBy,
        ...task.assignees.map((a) => a.userId),
      ]);
      recipients.delete(user.id);

      await NotificationsService.createMany(
        Array.from(recipients).map((uid) => ({
          userId: uid,
          taskId,
          subtaskId: input.subtaskId ?? null,
          type: NotificationType.NEW_COMMENT,
          title: `Bình luận mới tại ${task.taskCode}`,
          body: `${user.fullName}: ${input.content.slice(0, 140)}`,
        })),
        tx
      );

      return comment;
    });

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'comment:created',
      extraUserIds: mentionedIds,
      payload: {
        taskCode: task.taskCode,
        taskTitle: task.title,
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} vừa bình luận tại ${task.taskCode}`,
        comment: created,
      },
    });

    // Notify explicitly @mentioned colleagues via Zalo Bot if linked
    for (const uid of mentionedIds) {
      await ZaloService.dispatchForUser({
        userId: uid,
        text: `SAFCO - BẠN ĐƯỢC NHẮC TÊN TRONG BÌNH LUẬN\n\n${user.fullName} đã nhắc đến bạn tại công việc ${task.taskCode}: "${task.title}"\nNội dung: ${input.content.slice(0, 220)}`,
      });
    }

    return created;
  }

  static async update(user: AuthUser, commentId: number, content: string) {
    const comment = await prisma.taskComment.findFirst({ where: { id: commentId, deletedAt: null } });
    if (!comment) throw new NotFoundError('Không tìm thấy bình luận.');
    if (comment.authorId !== user.id) {
      throw new ForbiddenError('Bạn chỉ có thể sửa bình luận của chính mình.');
    }

    const updated = await prisma.taskComment.update({
      where: { id: commentId },
      data: { content, isEdited: true },
      include: {
        author: { select: { id: true, employeeCode: true, fullName: true, avatarUrl: true } },
      },
    });

    await RealtimeHub.emitTaskEvent({
      taskId: comment.taskId,
      event: 'comment:updated',
      payload: {
        actorId: user.id,
        actorName: user.fullName,
        comment: updated,
      },
    });

    return updated;
  }

  static async remove(user: AuthUser, commentId: number) {
    const comment = await prisma.taskComment.findFirst({ where: { id: commentId, deletedAt: null } });
    if (!comment) throw new NotFoundError('Không tìm thấy bình luận.');
    if (comment.authorId !== user.id && !isExecutive(user)) {
      throw new ForbiddenError('Bạn không có quyền xóa bình luận này.');
    }

    await prisma.taskComment.update({
      where: { id: commentId },
      data: { deletedAt: new Date() },
    });

    await RealtimeHub.emitTaskEvent({
      taskId: comment.taskId,
      event: 'comment:deleted',
      payload: {
        actorId: user.id,
        actorName: user.fullName,
        commentId,
      },
    });
  }
}
