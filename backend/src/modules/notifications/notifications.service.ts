import { NotificationType, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

export interface CreateNotificationInput {
  userId: number;
  taskId?: number | null;
  subtaskId?: number | null;
  type: NotificationType;
  title: string;
  body: string;
  linkUrl?: string | null;
}

export class NotificationsService {
  static async create(
    input: CreateNotificationInput,
    tx?: Prisma.TransactionClient
  ) {
    const client = tx ?? prisma;
    return client.taskNotification.create({
      data: {
        userId: input.userId,
        taskId: input.taskId ?? null,
        subtaskId: input.subtaskId ?? null,
        type: input.type,
        title: input.title,
        body: input.body,
        linkUrl: input.linkUrl ?? (input.taskId ? `/tasks/${input.taskId}` : null),
      },
    });
  }

  static async createMany(
    inputs: CreateNotificationInput[],
    tx?: Prisma.TransactionClient
  ) {
    if (inputs.length === 0) return;
    const client = tx ?? prisma;
    await client.taskNotification.createMany({
      data: inputs.map((i) => ({
        userId: i.userId,
        taskId: i.taskId ?? null,
        subtaskId: i.subtaskId ?? null,
        type: i.type,
        title: i.title,
        body: i.body,
        linkUrl: i.linkUrl ?? (i.taskId ? `/tasks/${i.taskId}` : null),
      })),
    });
  }

  static async listForUser(
    userId: number,
    params: { page: number; limit: number; unreadOnly?: boolean }
  ) {
    const where: Prisma.TaskNotificationWhereInput = {
      userId,
      ...(params.unreadOnly ? { isRead: false } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      prisma.taskNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.taskNotification.count({ where }),
      prisma.taskNotification.count({ where: { userId, isRead: false } }),
    ]);

    return { items, total, unreadCount };
  }

  static async markRead(userId: number, notificationId: number) {
    await prisma.taskNotification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  static async markAllRead(userId: number) {
    await prisma.taskNotification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }
}
