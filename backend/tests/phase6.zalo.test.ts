import { DeliveryStatus, NotificationChannel } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeReminderQueue } from '../src/jobs/reminder.queue';
import { decryptSecret, encryptSecret } from '../src/utils/crypto';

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

describe('Phase 6 Zalo Bot Platform Integration & Resilience Tests', () => {
  let admin: { token: string; userId: number };
  let director: { token: string; userId: number };
  let emp1: { token: string; userId: number };
  let emp2: { token: string; userId: number };
  const createdTaskIds: number[] = [];

  beforeAll(async () => {
    admin = await loginAs('admin@safco.vn');
    director = await loginAs('lehoanggiang@safco.vn');
    emp1 = await loginAs('votruonglam@safco.vn');
    emp2 = await loginAs('nguyenhuynhlam@safco.vn');
  });

  afterAll(async () => {
    if (createdTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    await prisma.employeeZaloAccount.deleteMany({
      where: { userId: { in: [emp1.userId, emp2.userId] } },
    });
    // Restore Bot Safco Agent config to LIVE if env token exists, else MOCK
    await prisma.zaloAccount.updateMany({
      data: {
        oaId: '2654916797201548653',
        oaName: 'Bot Safco Agent',
        appId: 'bot.wUeLkIyj',
        providerMode: process.env.ZALO_BOT_TOKEN ? 'LIVE' : 'MOCK',
      },
    });
    await closeReminderQueue();
    await prisma.$disconnect();
  });

  it('encrypts and decrypts Bot Token using AES-256-GCM safely', () => {
    const raw = '2654916797201548653:sample_secret_token';
    const cipher = encryptSecret(raw);
    expect(cipher).not.toContain(raw);
    expect(decryptSecret(cipher)).toBe(raw);
  });

  it('supports webhook secret verification, employee self-linking via /link SAF-0005, and task assignment dispatch', async () => {
    // 1. Configure Bot in MOCK mode with a webhook secret token
    const webhookSecret = 'safco-bot-secret-token-2026';
    const cfgRes = await request(app)
      .put('/api/v1/zalo/config')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        botId: '2654916797201548653',
        botName: 'Bot Safco Agent',
        botAccountName: 'bot.wUeLkIyj',
        providerMode: 'MOCK',
        isActive: true,
        webhookSecret,
      });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.hasWebhookSecret).toBe(true);

    // 2. Verify getMe works in MOCK mode
    const verifyRes = await request(app)
      .post('/api/v1/zalo/verify')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.bot.accountName).toBe('bot.wUeLkIyj');

    // 3. Webhook with INVALID X-Bot-Api-Secret-Token must be rejected (401)
    const linkWebhookPayload = {
      event_name: 'message.text.received',
      message: {
        message_id: 'msg_001',
        date: Date.now(),
        message_type: 'CHAT_TEXT',
        from: { id: 'chat_emp1_zalo_999', display_name: 'VÕ TRƯỜNG LÂM', is_bot: false },
        chat: { id: 'chat_emp1_zalo_999', chat_type: 'PRIVATE' },
        text: '/link SAF-0004',
      },
    };
    await request(app)
      .post('/api/v1/webhooks/zalo')
      .set('X-Bot-Api-Secret-Token', 'wrong-secret')
      .send(linkWebhookPayload)
      .expect(401);

    // 4. Webhook with VALID X-Bot-Api-Secret-Token auto-links SAF-0004 (emp1) to chat_emp1_zalo_999
    const webhookRes = await request(app)
      .post('/api/v1/webhooks/zalo')
      .set('X-Bot-Api-Secret-Token', webhookSecret)
      .send(linkWebhookPayload);
    expect(webhookRes.status).toBe(200);
    expect(webhookRes.body.data.actionTaken).toBe('linked_user_SAF-0004');

    // 5. Director assigns task to emp1 -> dispatches via ZALO_BOT_MOCK & records SENT log
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Kiểm thử thông báo qua Zalo Bot Platform',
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
    expect(sentLog?.providerName).toBe('ZALO_BOT_MOCK');
    expect(sentLog?.recipientZaloUid).toBe('chat_emp1_zalo_999');
    expect(sentLog?.externalMessageId).toMatch(/^mock_bot_/);
  });

  it('does NOT block main task workflow when Zalo Bot API fails, and records FAILED log', async () => {
    await request(app)
      .post(`/api/v1/zalo/employees/${emp2.userId}/link`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        zaloUserId: 'SIMULATE_FAIL',
        zaloDisplayName: 'Fail Simulation User',
        isFollowingOa: true,
      })
      .expect(200);

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Task vẫn tạo thành công khi Zalo Bot API gặp lỗi',
        assignmentType: 'DIRECT',
        mainAssigneeId: emp2.userId,
        priority: 'URGENT',
        deadline: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      });
    expect(taskRes.status).toBe(201);
    createdTaskIds.push(taskRes.body.data.id);

    const failLog = await prisma.notificationLog.findFirst({
      where: { recipientUserId: emp2.userId, status: DeliveryStatus.FAILED },
      orderBy: { createdAt: 'desc' },
    });
    expect(failLog).toBeTruthy();
    expect(failLog?.errorCode).toBe('MOCK_SIMULATED_ERROR');
  });
});
