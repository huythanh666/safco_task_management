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

  /**
   * Lock the parent task row (FOR UPDATE) inside the transaction so concurrent subtask
   * creations under the same parent task serialize cleanly without duplicate codes,
   * while subtasks under different parent tasks execute in parallel.
   */
  static async generateNextSubtaskCode(
    tx: Prisma.TransactionClient,
    parentTaskId: number,
    parentTaskCode: string
  ): Promise<string> {
    await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${parentTaskId} FOR UPDATE`;

    const existingCodes = await tx.taskSubtask.findMany({
      where: { parentTaskId },
      select: { subtaskCode: true },
    });

    let maxSeq = existingCodes.length;
    const prefix = `${parentTaskCode}-S`;
    for (const row of existingCodes) {
      if (row.subtaskCode.startsWith(prefix)) {
        const parsed = Number.parseInt(row.subtaskCode.slice(prefix.length), 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }

    return `${prefix}${String(maxSeq + 1).padStart(2, '0')}`;
  }
}
