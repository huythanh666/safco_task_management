import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { startAutomationScheduler, stopAutomationScheduler } from './jobs/automation.scheduler';
import { startKeepAliveJob, stopKeepAliveJob } from './jobs/keepalive.job';
import { startEmbeddedReminderWorker, stopEmbeddedReminderWorker } from './jobs/reminder.embedded-worker';
import { startZaloBotPoller, stopZaloBotPoller } from './jobs/zalo.poller';
import { RealtimeHub } from './modules/realtime/realtime.service';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`🚀 SAFCO Giao Việc API running at http://localhost:${env.PORT}`);
  console.log(`📚 Swagger UI available at http://localhost:${env.PORT}/api/docs`);
  startZaloBotPoller();
  startEmbeddedReminderWorker();
  startAutomationScheduler();
  startKeepAliveJob();
});

async function shutdown(signal: string) {
  console.log(`\nReceived ${signal}. Gracefully shutting down...`);
  RealtimeHub.closeAll();
  stopZaloBotPoller();
  stopAutomationScheduler();
  stopKeepAliveJob();
  await stopEmbeddedReminderWorker();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
