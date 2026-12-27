import { Worker } from 'bullmq';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { getRedisConnectionOptions } from './config/redis';
import { processReminderJob, reconcileDueReminders } from './jobs/reminder.processor';
import { REMINDER_QUEUE_NAME, ReminderJobData } from './jobs/reminder.queue';

const worker = new Worker<ReminderJobData>(
  REMINDER_QUEUE_NAME,
  async (job) => {
    const result = await processReminderJob(job.data.reminderId);
    console.log(`[Worker] Reminder #${result.reminderId} -> ${result.outcome} ${result.reason ?? ''}`);
    return result;
  },
  {
    connection: getRedisConnectionOptions(),
    concurrency: 5,
  }
);

worker.on('ready', () => {
  console.log(`⏰ SAFCO Reminder Worker connected to Redis (${env.REDIS_HOST}:${env.REDIS_PORT})`);
});

worker.on('failed', (job, err) => {
  console.error(`[Worker] Job ${job?.id} failed (attempt ${job?.attemptsMade}):`, err.message);
});

// Reconciliation sweep every 5 minutes in case Redis restarted or jobs missed enqueue
const RECONCILE_INTERVAL_MS = 5 * 60 * 1000;
const sweepTimer = setInterval(async () => {
  try {
    const count = await reconcileDueReminders();
    if (count > 0) {
      console.log(`[Worker] Reconciliation sweep processed ${count} due reminder(s).`);
    }
  } catch (err) {
    console.error('[Worker] Reconciliation sweep error:', err);
  }
}, RECONCILE_INTERVAL_MS);

async function shutdown(signal: string) {
  console.log(`\n[Worker] Received ${signal}. Shutting down gracefully...`);
  clearInterval(sweepTimer);
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
