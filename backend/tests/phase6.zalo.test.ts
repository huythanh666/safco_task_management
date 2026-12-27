import { DeliveryStatus, NotificationChannel } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeReminderQueue } from '../src/jobs/reminder.queue';
import { computeZaloWebhookMac, decryptSecret, encryptSecret } from '../src/utils/crypto';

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

describe('Phase 6 Zalo OA Integration & Resilience Tests', () => {
  let admin: { token: string; userId: number };
  let director: { token: string; userId: number };
  let emp1: { token: string; userId: number };
  let emp2: { token: string; userId: number };
  const createdTaskIds: number[] = [];

  beforeAll(async () => {
    admin = await loginAs('admin@safco.vn');
    director = await loginAs('giamdoc@safco.vn');
    emp1 = await loginAs('nhanvien1@safco.vn');
    emp2 = await loginAs('nhanvien2@safco.vn');
  });

  afterAll(async () => {
    if (createdTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    await prisma.employeeZaloAccount.deleteMany({
      where: { userId: { in: [emp1.userId, emp2.userId] } },
    });
    // Reset webhook secret back to null for clean dev DB
    await prisma.zaloAccount.updateMany({
      data: { encryptedWebhookSecret: null, providerMode: 'MOCK' },
    });
    await closeReminderQueue();
    await prisma.$disconnect();
  });

  it('encrypts and decrypts OAuth tokens using AES-256-GCM safely', () => {
    const raw = 'zalo_secret_token_2026_safco';
    const cipher = encryptSecret(raw);
    expect(cipher).not.toContain(raw);
    expect(decryptSecret(cipher)).toBe(raw);
  });

  it('links employee Zalo UID, dispatches task assignment via MockZaloProvider, and handles webhook follow/unfollow + signature', async () => {
    // 1. Admin configures Zalo OA in MOCK mode with a webhook secret
    const webhookSecret = 'safco_webhook_secret_2026';
    const cfgRes = await request(app)
      .put('/api/v1/zalo/config')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        oaId: 'SAFCO_OA_MOCK',
        oaName: 'SAFCO Official Account',
        appId: 'SAFCO_APP_01',
        providerMode: 'MOCK',
        isActive: true,
        webhookSecret,
      });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.hasWebhookSecret).toBe(true);

    // 2. Link emp1 to a valid Zalo UID
    const linkRes = await request(app)
      .post(`/api/v1/zalo/employees/${emp1.userId}/link`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        zaloUserId: 'zalo_uid_emp1_001',
        zaloDisplayName: 'Phạm Hoàng Nam',
        isFollowingOa: true,
      });
    expect(linkRes.status).toBe(200);

    // 3. Director assigns task to emp1 -> creates SENT log with providerName ZALO_OA_MOCK
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Kiểm thử thông báo Zalo OA khi giao việc',
        assignmentType: 'DIRECT',
        mainAssigneeId: emp1.userId,
        priority: 'HIGH',
        deadline: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      });
    expect(taskRes.status).toBe(201);
    createdTaskIds.push(taskRes.body.data.id);

    const sentLog = await prisma.notificationLog.findFirst({
      where: {
        recipientUserId: emp1.userId,
        channel: NotificationChannel.ZALO_OA,
        status: DeliveryStatus.SENT,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(sentLog).toBeTruthy();
    expect(sentLog?.providerName).toBe('ZALO_OA_MOCK');
    expect(sentLog?.externalMessageId).toMatch(/^mock_oa_/);

    // 4. Webhook with INVALID signature must be rejected with 401
    const unfollowBody = {
      app_id: 'SAFCO_APP_01',
      event_name: 'unfollow',
      timestamp: '1798386000',
      follower: { id: 'zalo_uid_emp1_001' },
    };
    await request(app)
      .post('/api/v1/webhooks/zalo')
      .set('X-ZEvent-Signature', 'mac=invalid_sig')
      .send(unfollowBody)
      .expect(401);

    // 5. Webhook with VALID MAC signature updates isFollowingOa = false
    const rawUnfollow = JSON.stringify(unfollowBody);
    const validMac = computeZaloWebhookMac('SAFCO_APP_01', rawUnfollow, '1798386000', webhookSecret);
    await request(app)
      .post('/api/v1/webhooks/zalo')
      .set('Content-Type', 'application/json')
      .set('X-ZEvent-Signature', `mac=${validMac}`)
      .send(rawUnfollow)
      .expect(200);

    // Next test-send to unfollowed user must be SKIPPED (USER_UNFOLLOWED_OA)
    const skipRes = await request(app)
      .post('/api/v1/zalo/test-send')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ userId: emp1.userId, message: 'Test sau khi unfollow' });
    expect(skipRes.status).toBe(200);
    expect(skipRes.body.data.status).toBe('SKIPPED');
    expect(skipRes.body.data.errorCode).toBe('USER_UNFOLLOWED_OA');
  });

  it('does NOT block main task workflow when Zalo API fails, and records FAILED log', async () => {
    // Link emp2 to special SIMULATE_FAIL UID to trigger deterministic provider failure
    await request(app)
      .post(`/api/v1/zalo/employees/${emp2.userId}/link`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        zaloUserId: 'SIMULATE_FAIL',
        zaloDisplayName: 'Test Fail User',
        isFollowingOa: true,
      })
      .expect(200);

    // Creating a task for emp2 MUST still succeed (201) even though Zalo failed!
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Task vẫn tạo thành công khi Zalo API gặp sự cố',
        assignmentType: 'DIRECT',
        mainAssigneeId: emp2.userId,
        priority: 'URGENT',
        deadline: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      });
    expect(taskRes.status).toBe(201);
    createdTaskIds.push(taskRes.body.data.id);

    const failLog = await prisma.notificationLog.findFirst({
      where: {
        recipientUserId: emp2.userId,
        status: DeliveryStatus.FAILED,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(failLog).toBeTruthy();
    expect(failLog?.errorCode).toBe('MOCK_SIMULATED_ERROR');
  });
});
