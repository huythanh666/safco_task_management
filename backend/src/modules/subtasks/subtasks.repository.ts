import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

const userMiniSelect = {
  id: true,
  employeeCode: true,
  fullName: true,
  email: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

export class SubtasksRepository {
  static findByParentTask(parentTaskId: number) {
    return prisma.taskSubtask.findMany({
      where: { parentTaskId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: {
        assignee: { select: userMiniSelect },
        assigner: { select: userMiniSelect },
        reviewer: { select: userMiniSelect },
        _count: { select: { files: { where: { deletedAt: null } }, comments: { where: { deletedAt: null } } } },
      },
    });
  }

  static findById(id: number) {
    return prisma.taskSubtask.findFirst({
      where: { id, deletedAt: null },
      include: {
        assignee: { select: userMiniSelect },
        assigner: { select: userMiniSelect },
        reviewer: { select: userMiniSelect },
        parentTask: {
          include: {
            assignees: { select: { userId: true } },
            subtasks: { where: { deletedAt: null }, select: { assignedTo: true, deletedAt: true } },
          },
        },
        files: {
          where: { deletedAt: null },
          include: { uploader: { select: userMiniSelect } },
        },
      },
    });
  }

  static async generateNextSubtaskCode(
    tx: Prisma.TransactionClient,
    parentTaskId: number,
    parentTaskCode: string
  ): Promise<string> {
    const count = await tx.taskSubtask.count({ where: { parentTaskId } });
    return `${parentTaskCode}-S${String(count + 1).padStart(2, '0')}`;
  }
}
