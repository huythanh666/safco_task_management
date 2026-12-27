import { AssignmentType, Prisma, TaskPriority } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { ForbiddenError, NotFoundError } from '../../utils/errors';

export type RecurrenceType = 'ONE_TIME' | 'WEEKLY';

export interface TaskRecurrenceRule {
  taskId: number;
  type: RecurrenceType;
  /** Days of week in VN timezone: 0=CN, 1=T2, 2=T3, 3=T4, 4=T5, 5=T6, 6=T7 */
  weekdays: number[];
  /** Start time in VN timezone "HH:mm" */
  startTimeVn: string;
  /** Duration from startDate to deadline in minutes */
  durationMinutes: number;
  /** Optional ISO date YYYY-MM-DD when recurrence stops */
  endDate: string | null;
  isActive: boolean;
  nextRunAt: string | null;
  lastGeneratedAt: string | null;
  generatedCount: number;
  /** Reference to original template task if this task was spawned by a recurring rule */
  templateTaskId?: number | null;
  /** Snapshot needed for auto-spawning next instance */
  snapshot: {
    title: string;
    description: string | null;
    assignmentType: AssignmentType;
    assignedDepartmentId: number | null;
    mainAssigneeId: number;
    priority: TaskPriority;
    createdBy: number;
  };
}

const CATEGORY = 'RECURRING_TASKS';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function settingKeyForTask(taskId: number): string {
  return `recurring_task_${taskId}`;
}

export function getVnWeekday(date: Date): number {
  return new Date(date.getTime() + VN_OFFSET_MS).getUTCDay();
}

export function getVnTimeHHmm(date: Date): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Computes the next UTC Date after `afterDate` matching one of `weekdays` (0=Sun..6=Sat)
 * at `startTimeVn` ("HH:mm") in Asia/Ho_Chi_Minh timezone.
 */
export function computeNextWeeklyRunAt(
  afterDate: Date,
  weekdays: number[],
  startTimeVn: string,
  endDate?: string | null
): Date | null {
  const validDays = Array.from(new Set(weekdays.filter((d) => d >= 0 && d <= 6)));
  if (validDays.length === 0) return null;

  const [hh, mm] = startTimeVn.split(':').map((n) => Number(n) || 0);
  const vnAfter = new Date(afterDate.getTime() + VN_OFFSET_MS);
  const endBoundUtc = endDate ? new Date(`${endDate}T23:59:59+07:00`) : null;

  for (let offsetDays = 0; offsetDays <= 14; offsetDays++) {
    const candidateVnMs = Date.UTC(
      vnAfter.getUTCFullYear(),
      vnAfter.getUTCMonth(),
      vnAfter.getUTCDate() + offsetDays,
      hh,
      mm,
      0
    );
    const candidateUtc = new Date(candidateVnMs - VN_OFFSET_MS);
    if (candidateUtc.getTime() <= afterDate.getTime()) continue;
    const dow = new Date(candidateVnMs).getUTCDay();
    if (!validDays.includes(dow)) continue;
    if (endBoundUtc && candidateUtc.getTime() > endBoundUtc.getTime()) return null;
    return candidateUtc;
  }

  return null;
}

export class RecurringTaskService {
  static async saveRuleForTask(params: {
    taskId: number;
    actorId: number;
    weekdays: number[];
    startDate: Date;
    deadline: Date;
    endDate?: string | null;
    snapshot: TaskRecurrenceRule['snapshot'];
  }): Promise<TaskRecurrenceRule> {
    const cleanWeekdays = Array.from(
      new Set((params.weekdays.length ? params.weekdays : [getVnWeekday(params.startDate)]).filter((d) => d >= 0 && d <= 6))
    ).sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b));

    const startTimeVn = getVnTimeHHmm(params.startDate);
    const durationMinutes = Math.max(30, Math.round((params.deadline.getTime() - params.startDate.getTime()) / 60000));
    const anchor = params.startDate.getTime() > Date.now() ? params.startDate : new Date();
    const nextRun = computeNextWeeklyRunAt(anchor, cleanWeekdays, startTimeVn, params.endDate ?? null);

    const rule: TaskRecurrenceRule = {
      taskId: params.taskId,
      type: 'WEEKLY',
      weekdays: cleanWeekdays,
      startTimeVn,
      durationMinutes,
      endDate: params.endDate ?? null,
      isActive: true,
      nextRunAt: nextRun ? nextRun.toISOString() : null,
      lastGeneratedAt: null,
      generatedCount: 0,
      templateTaskId: params.taskId,
      snapshot: params.snapshot,
    };

    await prisma.systemSetting.upsert({
      where: { settingKey: settingKeyForTask(params.taskId) },
      update: {
        settingValue: rule as unknown as Prisma.InputJsonValue,
        category: CATEGORY,
        description: `Lịch lặp hằng tuần cho công việc #${params.taskId}`,
        updatedBy: params.actorId,
      },
      create: {
        settingKey: settingKeyForTask(params.taskId),
        settingValue: rule as unknown as Prisma.InputJsonValue,
        category: CATEGORY,
        description: `Lịch lặp hằng tuần cho công việc #${params.taskId}`,
        updatedBy: params.actorId,
      },
    });

    return rule;
  }

  static async getRuleMapForTaskIds(taskIds: number[]): Promise<Map<number, TaskRecurrenceRule>> {
    const map = new Map<number, TaskRecurrenceRule>();
    if (taskIds.length === 0) return map;

    const keys = taskIds.map(settingKeyForTask);
    const rows = await prisma.systemSetting.findMany({
      where: { settingKey: { in: keys } },
    });

    for (const row of rows) {
      const val = row.settingValue as unknown as TaskRecurrenceRule;
      if (val && typeof val.taskId === 'number') {
        map.set(val.taskId, val);
      }
    }
    return map;
  }

  static async getRule(taskId: number): Promise<TaskRecurrenceRule | null> {
    const row = await prisma.systemSetting.findUnique({
      where: { settingKey: settingKeyForTask(taskId) },
    });
    if (!row) return null;
    return row.settingValue as unknown as TaskRecurrenceRule;
  }

  static async updateRule(
    user: AuthUser,
    taskId: number,
    input: { isActive?: boolean; weekdays?: number[]; endDate?: string | null }
  ): Promise<TaskRecurrenceRule> {
    const existing = await this.getRule(taskId);
    if (!existing) {
      throw new NotFoundError('Công việc này không có lịch lặp định kỳ hằng tuần.');
    }

    const isExec = user.roles.includes('SUPER_ADMIN') || user.roles.includes('DIRECTOR');
    if (!isExec && existing.snapshot.createdBy !== user.id) {
      throw new ForbiddenError('Chỉ người giao việc hoặc Ban điều hành mới được chỉnh sửa lịch định kỳ.');
    }

    const nextWeekdays = input.weekdays
      ? Array.from(new Set(input.weekdays.filter((d) => d >= 0 && d <= 6))).sort(
          (a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)
        )
      : existing.weekdays;
    const nextEndDate = input.endDate !== undefined ? input.endDate : existing.endDate;
    const nextActive = input.isActive !== undefined ? input.isActive : existing.isActive;
    const nextRun = nextActive
      ? computeNextWeeklyRunAt(new Date(), nextWeekdays, existing.startTimeVn, nextEndDate)
      : null;

    const updated: TaskRecurrenceRule = {
      ...existing,
      weekdays: nextWeekdays,
      endDate: nextEndDate,
      isActive: nextActive,
      nextRunAt: nextRun ? nextRun.toISOString() : null,
    };

    await prisma.systemSetting.update({
      where: { settingKey: settingKeyForTask(taskId) },
      data: {
        settingValue: updated as unknown as Prisma.InputJsonValue,
        updatedBy: user.id,
      },
    });

    return updated;
  }

  /**
   * Lists all active recurring rules whose nextRunAt <= now.
   */
  static async findDueRules(now: Date = new Date()): Promise<TaskRecurrenceRule[]> {
    const rows = await prisma.systemSetting.findMany({
      where: { category: CATEGORY },
    });

    const due: TaskRecurrenceRule[] = [];
    for (const row of rows) {
      const rule = row.settingValue as unknown as TaskRecurrenceRule;
      if (!rule || rule.type !== 'WEEKLY' || !rule.isActive || !rule.nextRunAt) continue;
      if (new Date(rule.nextRunAt).getTime() <= now.getTime()) {
        due.push(rule);
      }
    }
    return due;
  }

  static async markRuleTriggered(rule: TaskRecurrenceRule, triggeredStart: Date): Promise<TaskRecurrenceRule> {
    const nextRun = computeNextWeeklyRunAt(triggeredStart, rule.weekdays, rule.startTimeVn, rule.endDate);
    const updated: TaskRecurrenceRule = {
      ...rule,
      lastGeneratedAt: new Date().toISOString(),
      generatedCount: (rule.generatedCount ?? 0) + 1,
      nextRunAt: nextRun ? nextRun.toISOString() : null,
      isActive: nextRun ? rule.isActive : false,
    };

    await prisma.systemSetting.update({
      where: { settingKey: settingKeyForTask(rule.taskId) },
      data: {
        settingValue: updated as unknown as Prisma.InputJsonValue,
      },
    });

    return updated;
  }
}
