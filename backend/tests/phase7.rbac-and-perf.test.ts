import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeReminderQueue } from '../src/jobs/reminder.queue';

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

describe('Phase 7 RBAC, Optimistic Locking & Reporting Verification', () => {
  let admin: { token: string; userId: number };
  let director: { token: string; userId: number };
  let itLead: { token: string; userId: number };
  let emp1: { token: string; userId: number };
  const createdTaskIds: number[] = [];

  beforeAll(async () => {
    admin = await loginAs('admin@safco.vn');
    director = await loginAs('lehoanggiang@safco.vn');
    itLead = await loginAs('nguyenthinhuyendoan@safco.vn');
    emp1 = await loginAs('votruonglam@safco.vn');
  });

  afterAll(async () => {
    if (createdTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    await closeReminderQueue();
    await prisma.$disconnect();
  });

  it('enforces strict RBAC boundaries across Admin, Director, Lead, and Employee', async () => {
    // Employee CANNOT manage users, departments, roles, system settings, or audit logs
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({
        employeeCode: 'TEST-999',
        fullName: 'Unauthorized',
        email: 'unauth@safco.vn',
        password: 'Password123!',
        roles: ['EMPLOYEE'],
      })
      .expect(403);

    await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ code: 'FAKE', name: 'Fake Dept', leadUserId: emp1.userId })
      .expect(403);

    await request(app)
      .put('/api/v1/settings/reminders')
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({
        assignedImmediate: true,
        unacceptedWorkingHours: 2,
        beforeDeadlineHours: [24],
        atDeadline: true,
        overdueDays: [1],
      })
      .expect(403);

    await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${emp1.token}`)
      .expect(403);

    // Director CAN read audit logs and company reports, CANNOT mutate users/roles
    await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${director.token}`)
      .expect(200);

    await request(app)
      .put('/api/v1/users/1/roles')
      .set('Authorization', `Bearer ${director.token}`)
      .send({ roles: ['SUPER_ADMIN'] })
      .expect(403);

    // Admin CAN read roles & permissions
    const rolesRes = await request(app)
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(rolesRes.body.data).toHaveLength(4);
  });

  it('prevents concurrent overwrite using optimistic locking (version conflict 409)', async () => {
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Kiểm thử khóa lạc quan chống ghi đè đồng thời',
        assignmentType: 'DIRECT',
        mainAssigneeId: emp1.userId,
        priority: 'MEDIUM',
        deadline: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.id as number;
    const initialVersion = createRes.body.data.version as number;
    createdTaskIds.push(taskId);

    // First progress update increments version
    const p1 = await request(app)
      .patch(`/api/v1/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ progressPercent: 40, version: initialVersion });
    expect(p1.status).toBe(200);
    expect(p1.body.data.version).toBe(initialVersion + 1);

    // Stale update using initialVersion must be rejected with 409 VERSION_CONFLICT
    const staleUpdate = await request(app)
      .patch(`/api/v1/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ progressPercent: 80, version: initialVersion });
    expect(staleUpdate.status).toBe(409);
    expect(staleUpdate.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('supports Kanban, Calendar, Notifications pagination, and Swagger docs endpoint', async () => {
    const [kanban, calendar, notifs, docs] = await Promise.all([
      request(app).get('/api/v1/tasks/kanban').set('Authorization', `Bearer ${director.token}`),
      request(app).get('/api/v1/tasks/calendar').set('Authorization', `Bearer ${director.token}`),
      request(app).get('/api/v1/notifications?page=1&limit=10').set('Authorization', `Bearer ${emp1.token}`),
      request(app).get('/api/docs/'),
    ]);

    expect(kanban.status).toBe(200);
    expect(kanban.body.data).toHaveProperty('IN_PROGRESS');
    expect(calendar.status).toBe(200);
    expect(Array.isArray(calendar.body.data)).toBe(true);
    expect(notifs.status).toBe(200);
    expect(notifs.body.pagination).toBeDefined();
    expect(docs.status).toBe(200);
  });
});
