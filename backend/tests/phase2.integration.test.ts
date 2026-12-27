import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeReminderQueue } from '../src/jobs/reminder.queue';

const app = createApp();

interface Session {
  token: string;
  refreshToken: string;
  userId: number;
}

async function loginAs(email: string): Promise<Session> {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: 'Safco@2026',
  });
  expect(res.status).toBe(200);
  expect(res.body.success).toBe(true);
  return {
    token: res.body.data.accessToken,
    refreshToken: res.body.data.refreshToken,
    userId: res.body.data.user.id,
  };
}

describe('Phase 2 Core Backend Integration Tests', () => {
  let director: Session;
  let itLead: Session;
  let cungUngLead: Session;
  let itEmp1: Session;
  let itEmp2: Session;
  let cungUngEmp: Session;
  let itDeptId: number;
  const createdTaskIds: number[] = [];

  beforeAll(async () => {
    director = await loginAs('giamdoc@safco.vn');
    itLead = await loginAs('truongphong.it@safco.vn');
    cungUngLead = await loginAs('truongphong.cungung@safco.vn');
    itEmp1 = await loginAs('nhanvien1@safco.vn');
    itEmp2 = await loginAs('nhanvien2@safco.vn');
    cungUngEmp = await loginAs('nhanvien.cungung@safco.vn');

    const itDept = await prisma.department.findUniqueOrThrow({ where: { code: 'IT' } });
    itDeptId = itDept.id;
  });

  afterAll(async () => {
    if (createdTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    await closeReminderQueue();
    await prisma.$disconnect();
  });

  it('GET /health returns 200 ok with DB connected', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('Auth: rotates refresh token and revokes family on token reuse', async () => {
    const session = await loginAs('admin@safco.vn');

    // First refresh succeeds and rotates token
    const r1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(r1.status).toBe(200);
    const rotatedRefresh = r1.body.data.refreshToken;
    expect(rotatedRefresh).not.toBe(session.refreshToken);

    // Reusing old token must be detected and rejected
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // The newly issued token in the same family must now also be revoked
    const afterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotatedRefresh });
    expect(afterRevoke.status).toBe(401);
  });

  it('Workflow A: Direct assignment, anti-IDOR, revision loop, and final approval', async () => {
    const deadline = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    // Employee cannot create tasks
    const forbiddenCreate = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .send({
        title: 'Unauthorized task',
        assignmentType: 'DIRECT',
        mainAssigneeId: itEmp1.userId,
        priority: 'MEDIUM',
        deadline,
      });
    expect(forbiddenCreate.status).toBe(403);

    // Director creates direct task for IT Employee 1
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Đối soát tồn kho hệ thống ERP tháng 12',
        description: 'Kiểm tra chênh lệch tồn kho bếp trung tâm',
        assignmentType: 'DIRECT',
        mainAssigneeId: itEmp1.userId,
        priority: 'HIGH',
        deadline,
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.id as number;
    createdTaskIds.push(taskId);
    expect(createRes.body.data.status).toBe('PENDING_ACCEPTANCE');
    expect(createRes.body.data.isOverdue).toBe(false);

    // Anti-IDOR: Another employee (itEmp2) CANNOT view or update itEmp1's task
    const idorView = await request(app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${itEmp2.token}`);
    expect(idorView.status).toBe(403);

    // Employee 1 accepts task
    const acceptRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set('Authorization', `Bearer ${itEmp1.token}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('ACCEPTED');

    // Employee 1 updates progress to 60%
    const progRes = await request(app)
      .patch(`/api/v1/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .send({ progressPercent: 60, note: 'Đã đối soát 60% mã hàng' });
    expect(progRes.status).toBe(200);
    expect(progRes.body.data.status).toBe('IN_PROGRESS');
    expect(progRes.body.data.progressPercent).toBe(60);

    // Employee 1 submits work
    const submitRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .send({ submissionNote: 'Đã hoàn tất đối soát toàn bộ tồn kho' });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.status).toBe('SUBMITTED');

    // Director requests revision
    const revRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/request-revision`)
      .set('Authorization', `Bearer ${director.token}`)
      .send({ comment: 'Bổ sung đối soát thêm kho Cần Giờ' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.status).toBe('REVISION_REQUIRED');

    // Employee 1 resubmits & Director approves
    await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .send({ submissionNote: 'Đã bổ sung kho Cần Giờ đầy đủ' })
      .expect(200);

    const approveRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${director.token}`)
      .send({ comment: 'Đạt yêu cầu' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('COMPLETED');
    expect(approveRes.body.data.completedAt).toBeTruthy();
  });

  it('Workflow B: Department task, subtask rules, non-auto-completion, and deadline escalation', async () => {
    const parentDeadline = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const parentDeadlineIso = parentDeadline.toISOString();

    // Director assigns department task to IT department
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Triển khai nâng cấp hệ thống báo cáo quản trị',
        assignmentType: 'DEPARTMENT',
        assignedDepartmentId: itDeptId,
        priority: 'URGENT',
        deadline: parentDeadlineIso,
      });
    expect(createRes.status).toBe(201);
    const parentTaskId = createRes.body.data.id as number;
    createdTaskIds.push(parentTaskId);
    expect(createRes.body.data.mainAssigneeId).toBe(itLead.userId);

    // Anti-IDOR: Cung Ung Lead cannot view IT department task
    const crossDeptRes = await request(app)
      .get(`/api/v1/tasks/${parentTaskId}`)
      .set('Authorization', `Bearer ${cungUngLead.token}`);
    expect(crossDeptRes.status).toBe(403);

    // IT Lead cannot create subtask with deadline AFTER parent deadline
    const tooLateDeadline = new Date(parentDeadline.getTime() + 24 * 60 * 60 * 1000).toISOString();
    const badDeadlineSub = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({
        title: 'Subtask quá hạn cha',
        assignedTo: itEmp1.userId,
        priority: 'HIGH',
        deadline: tooLateDeadline,
      });
    expect(badDeadlineSub.status).toBe(400);
    expect(badDeadlineSub.body.error.code).toBe('DEADLINE_EXCEEDS_PARENT');

    // IT Lead cannot assign subtask to Cung Ung employee
    const validSubDeadline = new Date(parentDeadline.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const wrongDeptEmpSub = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({
        title: 'Subtask sai phòng ban',
        assignedTo: cungUngEmp.userId,
        priority: 'MEDIUM',
        deadline: validSubDeadline,
      });
    expect(wrongDeptEmpSub.status).toBe(403);
    expect(wrongDeptEmpSub.body.error.code).toBe('EMPLOYEE_NOT_IN_DEPARTMENT');

    // IT Lead creates valid subtask for IT Employee 1
    const subRes = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({
        title: 'Thiết kế API tổng hợp dữ liệu',
        assignedTo: itEmp1.userId,
        priority: 'HIGH',
        deadline: validSubDeadline,
      });
    expect(subRes.status).toBe(201);
    const subtaskId = subRes.body.data.id as number;

    // Employee requests subtask extension EXCEEDING parent deadline -> auto-escalates to Director!
    const escalatedDeadline = new Date(parentDeadline.getTime() + 48 * 60 * 60 * 1000).toISOString();
    const extRes = await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/deadline-extensions`)
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .send({
        requestedDeadline: escalatedDeadline,
        reason: 'Cần thêm thời gian tích hợp dữ liệu từ kế toán',
      });
    expect(extRes.status).toBe(201);
    expect(extRes.body.data.escalatedToDirector).toBe(true);
    const subtaskApprovalId = extRes.body.data.id as number;
    const parentApprovalId = extRes.body.data.escalatedParentApprovalId as number;

    // IT Lead CANNOT approve subtask extension before Director approves escalated parent extension
    const prematureApprove = await request(app)
      .post(`/api/v1/approvals/${subtaskApprovalId}/approve`)
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({ reviewerComment: 'Thử duyệt trước' });
    expect(prematureApprove.status).toBe(400);
    expect(prematureApprove.body.error.code).toBe('WAITING_PARENT_ESCALATION');

    // Director approves escalated parent extension -> originalDeadline preserved, currentDeadline updated!
    const dirApproveExt = await request(app)
      .post(`/api/v1/approvals/${parentApprovalId}/approve`)
      .set('Authorization', `Bearer ${director.token}`)
      .send({ reviewerComment: 'Đồng ý gia hạn công việc cha' });
    expect(dirApproveExt.status).toBe(200);

    const parentAfterExt = await request(app)
      .get(`/api/v1/tasks/${parentTaskId}`)
      .set('Authorization', `Bearer ${director.token}`);
    expect(parentAfterExt.body.data.originalDeadline).toBe(parentDeadlineIso);
    expect(parentAfterExt.body.data.currentDeadline).toBe(escalatedDeadline);

    // Now IT Lead approves subtask extension
    await request(app)
      .post(`/api/v1/approvals/${subtaskApprovalId}/approve`)
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({ reviewerComment: 'Đã duyệt gia hạn subtask' })
      .expect(200);

    // Employee completes & Lead approves the only subtask -> Parent task MUST NOT auto-complete!
    await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/accept`)
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .expect(200);
    await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/submit`)
      .set('Authorization', `Bearer ${itEmp1.token}`)
      .send({ submissionNote: 'Xong API tổng hợp' })
      .expect(200);
    await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/approve`)
      .set('Authorization', `Bearer ${itLead.token}`)
      .send({ comment: 'Tốt' })
      .expect(200);

    const parentCheck = await request(app)
      .get(`/api/v1/tasks/${parentTaskId}`)
      .set('Authorization', `Bearer ${director.token}`);
    expect(parentCheck.body.data.status).not.toBe('COMPLETED');
  });

  it('Deadlines Dashboard & Reports Dashboard return valid metrics', async () => {
    const [deadlineDash, reportDash, perfReport] = await Promise.all([
      request(app).get('/api/v1/deadlines/dashboard').set('Authorization', `Bearer ${director.token}`),
      request(app).get('/api/v1/reports/dashboard').set('Authorization', `Bearer ${director.token}`),
      request(app).get('/api/v1/reports/performance').set('Authorization', `Bearer ${director.token}`),
    ]);

    expect(deadlineDash.status).toBe(200);
    expect(deadlineDash.body.data.summary).toBeDefined();
    expect(reportDash.status).toBe(200);
    expect(reportDash.body.data.roleView).toBe('DIRECTOR');
    expect(perfReport.status).toBe(200);
    expect(perfReport.body.data.summary).toBeDefined();
  });
});
