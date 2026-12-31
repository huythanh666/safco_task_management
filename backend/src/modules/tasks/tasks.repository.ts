import { Prisma } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../config/prisma';

const userMiniSelect = {
  id: true,
  employeeCode: true,
  fullName: true,
  email: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

export const taskListInclude = {
  creator: { select: userMiniSelect },
  mainAssignee: { select: userMiniSelect },
  assignedDepartment: {
    select: {
      id: true,
      code: true,
      name: true,
      leadUser: { select: userMiniSelect },
    },
  },
  assignees: {
    include: { user: { select: userMiniSelect } },
  },
  _count: {
    select: {
      subtasks: { where: { deletedAt: null } },
      files: { where: { deletedAt: null } },
      comments: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.TaskInclude;

export const taskDetailInclude = {
  creator: { select: userMiniSelect },
  mainAssignee: { select: userMiniSelect },
  assignedDepartment: {
    select: {
      id: true,
      code: true,
      name: true,
      leadUser: { select: userMiniSelect },
    },
  },
  assignees: {
    include: { user: { select: userMiniSelect } },
  },
  subtasks: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
    include: {
      assignee: { select: userMiniSelect },
      reviewer: { select: userMiniSelect },
      _count: { select: { files: { where: { deletedAt: null } } } },
    },
  },
  files: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    include: { uploader: { select: userMiniSelect } },
  },
  approvals: {
    orderBy: { createdAt: 'desc' },
    include: {
      requester: { select: userMiniSelect },
      reviewer: { select: userMiniSelect },
    },
  },
  history: {
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { actor: { select: userMiniSelect } },
  },
} satisfies Prisma.TaskInclude;

export class TasksRepository {
  static findMany(where: Prisma.TaskWhereInput, orderBy: Prisma.TaskOrderByWithRelationInput, skip: number, take: number) {
    return Promise.all([
      prisma.task.findMany({
        where,
        include: taskListInclude,
        orderBy,
        skip,
        take,
      }),
      prisma.task.count({ where }),
    ]);
  }

  static findByIdDetailed(id: number) {
    return prisma.task.findFirst({
      where: { id, deletedAt: null },
      include: taskDetailInclude,
    });
  }

  static findByIdBasic(id: number) {
    return prisma.task.findFirst({
      where: { id, deletedAt: null },
      include: {
        assignees: { select: { userId: true } },
        subtasks: { where: { deletedAt: null }, select: { id: true, assignedTo: true, status: true, deletedAt: true } },
        assignedDepartment: { select: { id: true, code: true, name: true, leadUserId: true } },
      },
    });
  }

  /**
   * Generate a temporary guaranteed-unique placeholder code before INSERT so concurrent
   * task creations never collide on the UNIQUE task_code constraint.
   */
  static createTempTaskCode(): string {
    return `TMP-${crypto.randomBytes(8).toString('hex')}`;
  }

  /**
   * Assign the final human-readable TASK-XXXXXX code atomically from the database's
   * AUTO_INCREMENT primary key (zero race conditions under high concurrency).
   */
  static async assignFinalTaskCode(tx: Prisma.TransactionClient, taskId: number): Promise<string> {
    const primaryCode = `TASK-${String(taskId).padStart(6, '0')}`;
    const existing = await tx.task.findUnique({
      where: { taskCode: primaryCode },
      select: { id: true },
    });

    const finalCode =
      existing && existing.id !== taskId
        ? `${primaryCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        : primaryCode;

    await tx.task.update({
      where: { id: taskId },
      data: { taskCode: finalCode },
    });
    return finalCode;
  }
}
