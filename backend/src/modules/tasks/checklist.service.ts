import { Prisma } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { NotFoundError } from '../../utils/errors';
import { RealtimeHub } from '../realtime/realtime.service';
import { assertCanViewTask } from './task.policy';
import { TasksRepository } from './tasks.repository';

export interface TaskChecklistItem {
  id: string;
  title: string;
  isDone: boolean;
  createdBy: number;
  createdByName: string;
  createdAt: string;
  completedBy?: number | null;
  completedByName?: string | null;
  completedAt?: string | null;
}

const CHECKLIST_CATEGORY = 'TASK_CHECKLISTS';

function keyForTask(taskId: number): string {
  return `task_checklist_${taskId}`;
}

export class TaskChecklistService {
  static async getItems(taskId: number): Promise<TaskChecklistItem[]> {
    const row = await prisma.systemSetting.findUnique({ where: { settingKey: keyForTask(taskId) } });
    if (!row) return [];
    const arr = row.settingValue as unknown;
    return Array.isArray(arr) ? (arr as TaskChecklistItem[]) : [];
  }

  private static async saveItems(taskId: number, items: TaskChecklistItem[], actorId: number) {
    await prisma.systemSetting.upsert({
      where: { settingKey: keyForTask(taskId) },
      update: {
        settingValue: items as unknown as Prisma.InputJsonValue,
        category: CHECKLIST_CATEGORY,
        updatedBy: actorId,
      },
      create: {
        settingKey: keyForTask(taskId),
        settingValue: items as unknown as Prisma.InputJsonValue,
        category: CHECKLIST_CATEGORY,
        description: `Checklist nhanh cho công việc #${taskId}`,
        updatedBy: actorId,
      },
    });
  }

  static async addItem(user: AuthUser, taskId: number, title: string): Promise<TaskChecklistItem[]> {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    const items = await this.getItems(taskId);
    const nextItem: TaskChecklistItem = {
      id: crypto.randomUUID().slice(0, 12),
      title: title.trim(),
      isDone: false,
      createdBy: user.id,
      createdByName: user.fullName,
      createdAt: new Date().toISOString(),
    };
    const next = [...items, nextItem];
    await this.saveItems(taskId, next, user.id);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: task.taskCode,
        taskTitle: task.title,
        action: 'CHECKLIST_UPDATED',
        actorId: user.id,
        actorName: user.fullName,
        summary: `${user.fullName} vừa thêm mục kiểm tra mới tại ${task.taskCode}`,
      },
    });

    return next;
  }

  static async updateItem(
    user: AuthUser,
    taskId: number,
    itemId: string,
    patch: { isDone?: boolean; title?: string }
  ): Promise<TaskChecklistItem[]> {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    const items = await this.getItems(taskId);
    let found = false;
    const next = items.map((item) => {
      if (item.id !== itemId) return item;
      found = true;
      const nextDone = patch.isDone !== undefined ? patch.isDone : item.isDone;
      return {
        ...item,
        title: patch.title !== undefined ? patch.title.trim() : item.title,
        isDone: nextDone,
        completedBy: nextDone ? user.id : null,
        completedByName: nextDone ? user.fullName : null,
        completedAt: nextDone ? new Date().toISOString() : null,
      };
    });
    if (!found) throw new NotFoundError('Không tìm thấy mục checklist.');

    await this.saveItems(taskId, next, user.id);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: task.taskCode,
        taskTitle: task.title,
        action: 'CHECKLIST_UPDATED',
        actorId: user.id,
        actorName: user.fullName,
      },
    });

    return next;
  }

  static async deleteItem(user: AuthUser, taskId: number, itemId: string): Promise<TaskChecklistItem[]> {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    const items = await this.getItems(taskId);
    const next = items.filter((i) => i.id !== itemId);
    await this.saveItems(taskId, next, user.id);

    await RealtimeHub.emitTaskEvent({
      taskId,
      event: 'task:updated',
      payload: {
        taskCode: task.taskCode,
        taskTitle: task.title,
        action: 'CHECKLIST_UPDATED',
        actorId: user.id,
        actorName: user.fullName,
      },
    });

    return next;
  }
}
