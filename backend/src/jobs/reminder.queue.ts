import { Queue } from 'bullmq';
import { env } from '../config/env';
import { getRedisConnectionOptions } from '../config/redis';

export const REMINDER_QUEUE_NAME = 'safco-task-reminders';

export interface ReminderJobData {
  reminderId: number;
}

let reminderQueue: Queue<ReminderJobData> | null = null;

export function getReminderQueue(): Queue<ReminderJobData> | null {
  if (!env.REDIS_ENABLED) {
    return null;
  }
  if (!reminderQueue) {
    reminderQueue = new Queue<ReminderJobData>(REMINDER_QUEUE_NAME, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 30000, // 30s -> 1m -> 2m -> 4m -> 8m
        },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
  }
  return reminderQueue;
}

export async function closeReminderQueue(): Promise<void> {
  if (reminderQueue) {
    await reminderQueue.close();
    reminderQueue = null;
  }
}
