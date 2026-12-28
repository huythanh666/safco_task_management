import { ReminderStatus, ReminderType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { addWorkingHours, DEFAULT_WORK_HOURS, WorkHoursConfig } from '../utils/date';
import { getReminderQueue } from './reminder.queue';

export interface ReminderScheduleConfig {
  assignedImmediate: boolean;
  unacceptedWorkingHours: number;
  beforeDeadlineHours: number[];
  atDeadline: boolean;
  overdueDays: number[];
}

export const DEFAULT_REMINDER_CONFIG: ReminderScheduleConfig = {
  assignedImmediate: true,
  unacceptedWorkingHours: 2,
  beforeDeadlineHours: [24, 3],
  atDeadline: true,
  overdueDays: [1, 3],
};

export async function loadReminderAndWorkConfig(): Promise<{
  reminderConfig: ReminderScheduleConfig;
  workHours: WorkHoursConfig;
  holidayKeys: Set<string>;
}> {
  const [settings, holidays] = await Promise.all([
    prisma.systemSetting.findMany({
      where: { settingKey: { in: ['reminder_schedule', 'work_hours'] } },
    }),
    prisma.holiday.findMany({ select: { holidayDate: true } }),
  ]);

  const reminderRow = settings.find((s) => s.settingKey === 'reminder_schedule');
  const workHoursRow = settings.find((s) => s.settingKey === 'work_hours');

  const reminderConfig: ReminderScheduleConfig = {
    ...DEFAULT_REMINDER_CONFIG,
    ...((reminderRow?.settingValue as Partial<ReminderScheduleConfig>) ?? {}),
  };

  const workHours: WorkHoursConfig = {
    ...DEFAULT_WORK_HOURS,
    ...((workHoursRow?.settingValue as Partial<WorkHoursConfig>) ?? {}),
  };

  const holidayKeys = new Set(
    holidays.map((h) => h.holidayDate.toISOString().slice(0, 10))
  );

  return { reminderConfig, workHours, holidayKeys };
}

function buildDedupeKey(
  taskId: number,
  subtaskId: number | null,
  reminderType: ReminderType,
  anchorIso: string
): string {
  return `t:${taskId}:s:${subtaskId ?? 0}:${reminderType}:${anchorIso}`;
}

interface MilestoneSpec {
  reminderType: ReminderType;
  scheduledAt: Date;
  anchorIso: string;
}

function buildMilestones(
  assignedAt: Date,
  deadline: Date,
  config: ReminderScheduleConfig,
  workHours: WorkHoursConfig,
  holidayKeys: Set<string>,
  includeAssignmentMilestones: boolean
): MilestoneSpec[] {
  const milestones: MilestoneSpec[] = [];
  const now = new Date();
  const deadlineIso = deadline.toISOString();

  if (includeAssignmentMilestones) {
    if (config.assignedImmediate) {
      milestones.push({
        reminderType: ReminderType.ASSIGNED_IMMEDIATE,
        scheduledAt: now,
        anchorIso: assignedAt.toISOString(),
      });
    }
    if (config.unacceptedWorkingHours > 0) {
      milestones.push({
        reminderType: ReminderType.UNACCEPTED_2H,
        scheduledAt: addWorkingHours(assignedAt, config.unacceptedWorkingHours, workHours, holidayKeys),
        anchorIso: assignedAt.toISOString(),
      });
    }
  }

  for (const h of config.beforeDeadlineHours) {
    const scheduledAt = new Date(deadline.getTime() - h * 60 * 60 * 1000);
    if (scheduledAt.getTime() <= now.getTime()) continue;
    const type =
      h === 24 ? ReminderType.BEFORE_24H : h === 3 ? ReminderType.BEFORE_3H : ReminderType.CUSTOM;
    milestones.push({
      reminderType: type,
      scheduledAt,
      anchorIso: `${deadlineIso}:-${h}h`,
    });
  }

  if (config.atDeadline && deadline.getTime() > now.getTime()) {
    milestones.push({
      reminderType: ReminderType.AT_DEADLINE,
      scheduledAt: deadline,
      anchorIso: deadlineIso,
    });
  }

  for (const d of config.overdueDays) {
    const scheduledAt = new Date(deadline.getTime() + d * 24 * 60 * 60 * 1000);
    const type =
      d === 1 ? ReminderType.OVERDUE_1D : d === 3 ? ReminderType.OVERDUE_3D : ReminderType.CUSTOM;
    milestones.push({
      reminderType: type,
      scheduledAt,
      anchorIso: `${deadlineIso}:+${d}d`,
    });
  }

  return milestones;
}

export class ReminderScheduler {
  static async scheduleForTask(
    params: {
      taskId: number;
      subtaskId?: number | null;
      targetUserId: number;
      assignedAt: Date;
      deadline: Date;
      includeAssignmentMilestones?: boolean;
    }
  ) {
    const { reminderConfig, workHours, holidayKeys } = await loadReminderAndWorkConfig();
    const milestones = buildMilestones(
      params.assignedAt,
      params.deadline,
      reminderConfig,
      workHours,
      holidayKeys,
      params.includeAssignmentMilestones ?? true
    );

    const queue = getReminderQueue();
    const createdOrExisting = [];

    for (const m of milestones) {
      const dedupeKey = buildDedupeKey(params.taskId, params.subtaskId ?? null, m.reminderType, m.anchorIso);

      // Idempotent duplicate prevention using unique dedupeKey
      const existing = await prisma.taskReminder.findUnique({ where: { dedupeKey } });
      if (existing) {
        createdOrExisting.push(existing);
        continue;
      }

      const reminder = await prisma.taskReminder.create({
        data: {
          taskId: params.taskId,
          subtaskId: params.subtaskId ?? null,
          targetUserId: params.targetUserId,
          reminderType: m.reminderType,
          scheduledAt: m.scheduledAt,
          dedupeKey,
          status: ReminderStatus.SCHEDULED,
        },
      });

      const delay = Math.max(0, m.scheduledAt.getTime() - Date.now());
      if (queue) {
        try {
          const jobId = `rem_${reminder.id}`;
          await queue.add('send-reminder', { reminderId: reminder.id }, { delay, jobId });
          const updated = await prisma.taskReminder.update({
            where: { id: reminder.id },
            data: { bullmqJobId: jobId },
          });
          createdOrExisting.push(updated);
        } catch (err) {
          // Never block main workflow if Redis is temporarily down; automation sweep will pick it up
          console.warn(`[ReminderScheduler] Redis enqueue failed for reminder ${reminder.id}:`, err);
          createdOrExisting.push(reminder);
        }
      } else {
        createdOrExisting.push(reminder);
      }
    }

    return createdOrExisting;
  }

  static async cancelReminders(filter: {
    taskId: number;
    subtaskId?: number | null;
    onlyTypes?: ReminderType[];
    parentOnly?: boolean;
  }) {
    const pending = await prisma.taskReminder.findMany({
      where: {
        taskId: filter.taskId,
        ...(filter.parentOnly ? { subtaskId: null } : filter.subtaskId !== undefined ? { subtaskId: filter.subtaskId } : {}),
        ...(filter.onlyTypes ? { reminderType: { in: filter.onlyTypes } } : {}),
        status: ReminderStatus.SCHEDULED,
      },
    });

    if (pending.length === 0) return 0;

    const now = new Date();
    await prisma.taskReminder.updateMany({
      where: { id: { in: pending.map((r) => r.id) } },
      data: { status: ReminderStatus.CANCELLED, cancelledAt: now },
    });

    // Best-effort remove delayed jobs from BullMQ
    try {
      const queue = getReminderQueue();
      if (queue) {
        for (const r of pending) {
          if (r.bullmqJobId) {
            const job = await queue.getJob(r.bullmqJobId);
            if (job) {
              await job.remove().catch(() => {});
            }
          }
        }
      }
    } catch (err) {
      console.warn('[ReminderScheduler] Failed to remove jobs from BullMQ:', err);
    }

    return pending.length;
  }

  static async rescheduleOnDeadlineChange(params: {
    taskId: number;
    subtaskId?: number | null;
    targetUserId: number;
    newDeadline: Date;
  }) {
    await this.cancelReminders({
      taskId: params.taskId,
      ...(params.subtaskId ? { subtaskId: params.subtaskId } : { parentOnly: true }),
      onlyTypes: [
        ReminderType.BEFORE_24H,
        ReminderType.BEFORE_3H,
        ReminderType.AT_DEADLINE,
        ReminderType.OVERDUE_1D,
        ReminderType.OVERDUE_3D,
        ReminderType.CUSTOM,
      ],
    });

    return this.scheduleForTask({
      taskId: params.taskId,
      subtaskId: params.subtaskId ?? null,
      targetUserId: params.targetUserId,
      assignedAt: new Date(),
      deadline: params.newDeadline,
      includeAssignmentMilestones: false,
    });
  }
}
