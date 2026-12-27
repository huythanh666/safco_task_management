import { ReminderStatus, ReminderType } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { processReminderJob } from '../src/jobs/reminder.processor';
import { closeReminderQueue } from '../src/jobs/reminder.queue';
import { ReminderScheduler } from '../src/jobs/reminder.scheduler';

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: 'Safco@2026',
  });
  expect(res.status).toBe(200);
  return {
    token: res.body.data.accessToken as string,
    userId: res.body.data.user.id as number,
  };
}

describe('Phase 5 Deadline Automation & BullMQ Reminders Tests', () => {
  let director: { token: string; userId: number };
  let emp1: { token: string; userId: number };
  const createdTaskIds: number[] = [];

  beforeAll(async () => {
    director = await loginAs('lehoanggiang@safco.vn');
    emp1 = await loginAs('votruonglam@safco.vn');
  });

  afterAll(async () => {
    if (createdTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    await closeReminderQueue();
    await prisma.$disconnect();
  });

  it('schedules 7 reminder milestones, prevents duplicates, cancels on accept, reschedules on extension, processes idempotently, and cancels on completion', async () => {
    const initialDeadline = new Date(Date.now() + 72 * 3600 * 1000);

    // 1. Director creates task -> automatically schedules 7 reminders in MySQL + BullMQ Redis
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Kiểm thử hệ thống tự động nhắc deadline BullMQ',
        assignmentType: 'DIRECT',
        mainAssigneeId: emp1.userId,
        priority: 'HIGH',
        deadline: initialDeadline.toISOString(),
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.id as number;
    createdTaskIds.push(taskId);

    const remindersRes = await request(app)
      .get(`/api/v1/tasks/${taskId}/reminders`)
      .set('Authorization', `Bearer ${director.token}`);
    expect(remindersRes.status).toBe(200);
    const reminders = remindersRes.body.data as Array<{
      id: number;
      reminderType: ReminderType;
      status: ReminderStatus;
      bullmqJobId: string | null;
      scheduledAt: string;
    }>;

    const types = reminders.map((r) => r.reminderType);
    expect(types).toContain(ReminderType.ASSIGNED_IMMEDIATE);
    expect(types).toContain(ReminderType.UNACCEPTED_2H);
    expect(types).toContain(ReminderType.BEFORE_24H);
    expect(types).toContain(ReminderType.BEFORE_3H);
    expect(types).toContain(ReminderType.AT_DEADLINE);
    expect(types).toContain(ReminderType.OVERDUE_1D);
    expect(types).toContain(ReminderType.OVERDUE_3D);
    // BullMQ jobs should be linked with Redis running
    expect(reminders.every((r) => r.bullmqJobId !== null)).toBe(true);

    // 2. Duplicate prevention: scheduling again with same anchor creates 0 duplicates
    const beforeCount = await prisma.taskReminder.count({ where: { taskId } });
    await ReminderScheduler.scheduleForTask({
      taskId,
      targetUserId: emp1.userId,
      assignedAt: new Date(createRes.body.data.createdAt),
      deadline: initialDeadline,
      includeAssignmentMilestones: false,
    });
    const afterCount = await prisma.taskReminder.count({ where: { taskId } });
    expect(afterCount).toBe(beforeCount);

    // 3. Employee accepts task -> UNACCEPTED_2H reminder must be CANCELLED automatically
    await request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .expect(200);

    const unaccepted = await prisma.taskReminder.findFirstOrThrow({
      where: { taskId, reminderType: ReminderType.UNACCEPTED_2H },
    });
    expect(unaccepted.status).toBe(ReminderStatus.CANCELLED);

    // 4. Process BEFORE_24H reminder job -> creates Notification + NotificationLog, marks SENT
    const before24 = await prisma.taskReminder.findFirstOrThrow({
      where: { taskId, reminderType: ReminderType.BEFORE_24H, status: ReminderStatus.SCHEDULED },
    });
    const firstRun = await processReminderJob(before24.id);
    expect(firstRun.outcome).toBe('SENT');

    const logRow = await prisma.notificationLog.findFirst({
      where: { reminderId: before24.id, channel: 'IN_APP' },
    });
    expect(logRow).toBeTruthy();
    expect(logRow?.status).toBe('SENT');
    const logsAfterFirstRun = await prisma.notificationLog.count({ where: { reminderId: before24.id } });
    expect(logsAfterFirstRun).toBeGreaterThanOrEqual(1);

    // Re-running the same job MUST be idempotent (SKIPPED, 0 additional logs across all channels)
    const secondRun = await processReminderJob(before24.id);
    expect(secondRun.outcome).toBe('SKIPPED');
    const logsAfterSecondRun = await prisma.notificationLog.count({ where: { reminderId: before24.id } });
    expect(logsAfterSecondRun).toBe(logsAfterFirstRun);

    // 5. Approve deadline extension -> cancels old SCHEDULED deadline reminders and schedules new ones
    const extendedDeadline = new Date(initialDeadline.getTime() + 48 * 3600 * 1000);
    const extReq = await request(app)
      .post(`/api/v1/tasks/${taskId}/deadline-extensions`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({
        requestedDeadline: extendedDeadline.toISOString(),
        reason: 'Cần thêm 2 ngày kiểm thử tải hệ thống',
      });
    expect(extReq.status).toBe(201);

    await request(app)
      .post(`/api/v1/approvals/${extReq.body.data.id}/approve`)
      .set('Authorization', `Bearer ${director.token}`)
      .send({ reviewerComment: 'Đồng ý gia hạn' })
      .expect(200);

    const newAtDeadline = await prisma.taskReminder.findFirst({
      where: {
        taskId,
        reminderType: ReminderType.AT_DEADLINE,
        status: ReminderStatus.SCHEDULED,
      },
    });
    expect(newAtDeadline).toBeTruthy();
    expect(newAtDeadline?.scheduledAt.toISOString()).toBe(extendedDeadline.toISOString());

    // 6. Submitting & Approving task cancels ALL remaining SCHEDULED reminders
    await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ submissionNote: 'Hoàn tất kiểm thử nhắc việc' })
      .expect(200);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${director.token}`)
      .send({ comment: 'Đạt' })
      .expect(200);

    const stillScheduled = await prisma.taskReminder.count({
      where: { taskId, status: ReminderStatus.SCHEDULED },
    });
    expect(stillScheduled).toBe(0);
  });
});
