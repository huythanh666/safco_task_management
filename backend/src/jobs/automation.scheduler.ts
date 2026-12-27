import { RecurringTaskService } from '../modules/tasks/recurring.service';
import { TasksService } from '../modules/tasks/tasks.service';
import { reconcileDueReminders } from './reminder.processor';

let timer: NodeJS.Timeout | null = null;
let running = false;

async function tickAutomation() {
  if (running) return;
  running = true;
  try {
    // 1. Reconcile any due deadline / overdue reminders (notifies BOTH assigner & assignee on overdue)
    const sentReminders = await reconcileDueReminders();
    if (sentReminders > 0) {
      console.log(`[Automation] Processed ${sentReminders} due deadline/overdue reminder(s).`);
    }

    // 2. Spawn any due weekly recurring tasks automatically
    const dueRules = await RecurringTaskService.findDueRules(new Date());
    for (const rule of dueRules) {
      try {
        const created = await TasksService.spawnNextRecurringInstance(rule);
        console.log(
          `[Automation] Spawned weekly recurring task ${created.taskCode} (from template #${rule.taskId}).`
        );
      } catch (err) {
        console.error(`[Automation] Failed to spawn recurring task #${rule.taskId}:`, err);
      }
    }
  } catch (err) {
    console.error('[Automation] Scheduler tick error:', err);
  } finally {
    running = false;
  }
}

export function startAutomationScheduler() {
  if (timer) return;
  // First sweep 10s after boot, then every 60 seconds
  setTimeout(() => {
    void tickAutomation();
  }, 10_000);
  timer = setInterval(() => {
    void tickAutomation();
  }, 60_000);
  console.log('⏱️ SAFCO Deadline & Weekly Recurring Task Scheduler started (60s interval)');
}

export function stopAutomationScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
