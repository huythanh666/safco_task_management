import { Worker } from 'bullmq';
import { env } from '../config/env';
import { getRedisConnectionOptions } from '../config/redis';
import { processReminderJob } from './reminder.processor';
import { REMINDER_QUEUE_NAME, ReminderJobData } from './reminder.queue';

let embeddedWorker: Worker<ReminderJobData> | null = null;

/**
 * Starts the BullMQ Redis Worker embedded inside the API web service process
 * so Render deployments get full Redis + BullMQ delayed reminder jobs
 * without needing a separate paid background worker instance.
 */
export function startEmbeddedReminderWorker() {
  if (!env.REDIS_ENABLED) {
    console.log('ℹ️ Redis BullMQ worker skipped (REDIS_ENABLED=false); using DB sweep scheduler.');
    return;
  }
  if (embeddedWorker) return;

  try {
    embeddedWorker = new Worker<ReminderJobData>(
      REMINDER_QUEUE_NAME,
      async (job) => {
        const result = await processReminderJob(job.data.reminderId);
        console.log(`[BullMQ] Reminder #${result.reminderId} -> ${result.outcome} ${result.reason ?? ''}`);
        return result;
      },
      {
        connection: getRedisConnectionOptions(),
        concurrency: 5,
      }
    );

    embeddedWorker.on('ready', () => {
      console.log('⚡ SAFCO BullMQ Redis Worker connected and ready');
    });

    embeddedWorker.on('error', (err) => {
      // Never crash the Express API if Redis temporarily drops
      console.warn('[BullMQ] Redis connection warning:', err.message);
    });

    embeddedWorker.on('failed', (job, err) => {
      console.error(`[BullMQ] Job ${job?.id} failed (attempt ${job?.attemptsMade}):`, err.message);
    });
  } catch (err) {
    console.warn('[BullMQ] Failed to start embedded Redis worker:', err);
  }
}

export async function stopEmbeddedReminderWorker() {
  if (embeddedWorker) {
    await embeddedWorker.close().catch(() => {});
    embeddedWorker = null;
  }
}
