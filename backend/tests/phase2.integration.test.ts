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

describe('Phase 2 Core Backend Integration Tests (SAFCO 3-Tier Hierarchy & Borrow Rules)', () => {
  let sssDirector: Session;    // LÊ HOÀNG GIANG (SSS)
  let ssWorkshop: Session;     // TỐNG PHƯỚC THÀNH (SS)
  let ktLead: Session;         // NGUYỄN THỊ NGUYÊN ĐOAN (S - KT_TH)
  let kdLead1: Session;        // PHAN THỊ MỘNG AN (S - KINH_DOANH)
  let kdLead2: Session;        // MÃ TRÍ HẢI (S - KINH_DOANH)
  let ktEmp1: Session;         // VÕ TRƯỜNG LÂM (STAFF - KT_TH)
  let ktEmp2: Session;         // NGUYỄN HUỲNH LAM (STAFF - KT_TH)
  let kdEmp1: Session;         // PHẠM VÕ THANH PHONG (STAFF - KINH_DOANH)
  let ktDeptId: number;
  let kdDeptId: number;
  const createdTaskIds: number[] = [];

  beforeAll(async () => {
    sssDirector = await loginAs('lehoanggiang@safco.vn');
    ssWorkshop = await loginAs('tongphuocthanh@safco.vn');
    ktLead = await loginAs('nguyenthinhuyendoan@safco.vn');
    kdLead1 = await loginAs('phanthimongan@safco.vn');
    kdLead2 = await loginAs('matrihai@safco.vn');
    ktEmp1 = await loginAs('votruonglam@safco.vn');
    ktEmp2 = await loginAs('nguyenhuynhlam@safco.vn');
    kdEmp1 = await loginAs('phamvothanhphong@safco.vn');

    const [ktDept, kdDept] = await Promise.all([
      prisma.department.findUniqueOrThrow({ where: { code: 'KT_TH' } }),
      prisma.department.findUniqueOrThrow({ where: { code: 'KINH_DOANH' } }),
    ]);
    ktDeptId = ktDept.id;
    kdDeptId = kdDept.id;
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

    const r1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(r1.status).toBe(200);
    const rotatedRefresh = r1.body.data.refreshToken;
    expect(rotatedRefresh).not.toBe(session.refreshToken);

    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    const afterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotatedRefresh });
    expect(afterRevoke.status).toBe(401);
  });

  it('Workflow A: Direct assignment, hierarchy check, anti-IDOR, revision loop, and final approval', async () => {
    const deadline = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    // STAFF cannot create tasks
    await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ktEmp1.token}`)
      .send({
        title: 'Unauthorized task',
        assignmentType: 'DIRECT',
        mainAssigneeId: ktEmp1.userId,
        priority: 'MEDIUM',
        deadline,
      })
      .expect(403);

    // S cannot assign upward to SS or SSS
    const upwardRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ktLead.token}`)
      .send({
        title: 'Cố giao ngược cấp trên',
        assignmentType: 'DIRECT',
        mainAssigneeId: ssWorkshop.userId,
        priority: 'MEDIUM',
        deadline,
      });
    expect(upwardRes.status).toBe(403);
    expect(upwardRes.body.error.code).toBe('HIERARCHY_VIOLATION');

    // SS (Quản đốc xưởng) CAN create direct task for STAFF
    const ssTaskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ssWorkshop.token}`)
      .send({
        title: 'Kiểm kê kho hàng hóa sơ chế cuối tháng',
        assignmentType: 'DIRECT',
        mainAssigneeId: ktEmp1.userId,
        priority: 'HIGH',
        deadline,
      });
    expect(ssTaskRes.status).toBe(201);
    createdTaskIds.push(ssTaskRes.body.data.id);

    // SSS (Tổng giám đốc) creates direct task for ktEmp1
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${sssDirector.token}`)
      .send({
        title: 'Đối soát công nợ kế toán tháng 12',
        description: 'Kiểm tra công nợ 6 công ty',
        assignmentType: 'DIRECT',
        mainAssigneeId: ktEmp1.userId,
        priority: 'HIGH',
        deadline,
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.id as number;
    createdTaskIds.push(taskId);
    expect(createRes.body.data.status).toBe('PENDING_ACCEPTANCE');

    // Anti-IDOR: Another employee (ktEmp2) CANNOT view ktEmp1's task
    await request(app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${ktEmp2.token}`)
      .expect(403);

    // ktEmp1 accepts -> progress 60% -> submits -> SSS requests revision -> resubmits -> approves
    await request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set('Authorization', `Bearer ${ktEmp1.token}`)
      .expect(200);

    const progRes = await request(app)
      .patch(`/api/v1/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${ktEmp1.token}`)
      .send({ progressPercent: 60, note: 'Đã đối soát 60%' });
    expect(progRes.status).toBe(200);
    expect(progRes.body.data.status).toBe('IN_PROGRESS');

    await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${ktEmp1.token}`)
      .send({ submissionNote: 'Đã hoàn tất đối soát' })
      .expect(200);

    const revRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/request-revision`)
      .set('Authorization', `Bearer ${sssDirector.token}`)
      .send({ comment: 'Bổ sung đối soát thêm Cần Giờ' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.status).toBe('REVISION_REQUIRED');

    await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${ktEmp1.token}`)
      .send({ submissionNote: 'Đã bổ sung đầy đủ' })
      .expect(200);

    const approveRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${sssDirector.token}`)
      .send({ comment: 'Đạt yêu cầu' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('COMPLETED');
  });

  it('Workflow B: Department task, multiple S leads, cross-department BORROW confirmation + S notification, and escalation', async () => {
    const parentDeadline = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const parentDeadlineIso = parentDeadline.toISOString();

    // SSS assigns department task to PHÒNG KINH DOANH
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${sssDirector.token}`)
      .send({
        title: 'Triển khai kế hoạch thu mua & báo giá tuần mới',
        assignmentType: 'DEPARTMENT',
        assignedDepartmentId: kdDeptId,
        priority: 'URGENT',
        deadline: parentDeadlineIso,
      });
    expect(createRes.status).toBe(201);
    const parentTaskId = createRes.body.data.id as number;
    createdTaskIds.push(parentTaskId);

    // Anti-IDOR: KT_TH Lead (nguyenthinhuyendoan) CANNOT view KINH_DOANH task
    await request(app)
      .get(`/api/v1/tasks/${parentTaskId}`)
      .set('Authorization', `Bearer ${ktLead.token}`)
      .expect(403);

    // Any S manager of KINH_DOANH (including Mã Trí Hải kdLead2, not just leadUserId) CAN view and divide subtasks!
    const validSubDeadline = new Date(parentDeadline.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const kdSubRes = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${kdLead2.token}`)
      .send({
        title: 'Liên hệ nhà cung cấp báo giá',
        assignedTo: kdEmp1.userId,
        priority: 'HIGH',
        deadline: validSubDeadline,
      });
    expect(kdSubRes.status).toBe(201);
    expect(kdSubRes.body.data.isBorrowed).toBe(false);

    // Cross-department BORROW: kdLead1 (S - KINH_DOANH) tries to assign subtask to ktEmp1 (STAFF - KT_TH) WITHOUT confirmBorrow -> 409!
    const borrowNeedConfirm = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${kdLead1.token}`)
      .send({
        title: 'Đối chiếu số liệu hóa đơn đầu vào',
        assignedTo: ktEmp1.userId,
        priority: 'HIGH',
        deadline: validSubDeadline,
      });
    expect(borrowNeedConfirm.status).toBe(409);
    expect(borrowNeedConfirm.body.error.code).toBe('BORROW_CONFIRMATION_REQUIRED');
    expect(borrowNeedConfirm.body.error.details.targetDepartment.name).toBe('PHÒNG KẾ TOÁN - TỔNG HỢP');
    expect(borrowNeedConfirm.body.error.details.targetManagers.some((m: { id: number }) => m.id === ktLead.userId)).toBe(true);

    // Confirm borrow -> succeeds (201), marks isBorrowed=true, AND notifies S of KT_TH (ktLead)!
    const borrowConfirmed = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${kdLead1.token}`)
      .send({
        title: 'Đối chiếu số liệu hóa đơn đầu vào',
        assignedTo: ktEmp1.userId,
        priority: 'HIGH',
        deadline: validSubDeadline,
        confirmBorrow: true,
      });
    expect(borrowConfirmed.status).toBe(201);
    expect(borrowConfirmed.body.data.isBorrowed).toBe(true);
    expect(borrowConfirmed.body.data.borrowedFromDeptId).toBe(ktDeptId);

    const borrowNotice = await prisma.taskNotification.findFirst({
      where: {
        userId: ktLead.userId,
        taskId: parentTaskId,
        subtaskId: borrowConfirmed.body.data.id,
        type: 'CROSS_DEPT_BORROW_NOTICE',
      },
    });
    expect(borrowNotice).toBeTruthy();

    // Subtask deadline cannot exceed parent deadline
    const tooLateDeadline = new Date(parentDeadline.getTime() + 24 * 60 * 60 * 1000).toISOString();
    const badDeadlineSub = await request(app)
      .post(`/api/v1/tasks/${parentTaskId}/subtasks`)
      .set('Authorization', `Bearer ${kdLead2.token}`)
      .send({
        title: 'Subtask quá hạn cha',
        assignedTo: kdEmp1.userId,
        priority: 'HIGH',
        deadline: tooLateDeadline,
      });
    expect(badDeadlineSub.status).toBe(400);
    expect(badDeadlineSub.body.error.code).toBe('DEADLINE_EXCEEDS_PARENT');

    // Subtask extension exceeding parent deadline escalates to SSS Director!
    const subtaskId = kdSubRes.body.data.id as number;
    const escalatedDeadline = new Date(parentDeadline.getTime() + 48 * 60 * 60 * 1000).toISOString();
    const extRes = await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/deadline-extensions`)
      .set('Authorization', `Bearer ${kdEmp1.token}`)
      .send({
        requestedDeadline: escalatedDeadline,
        reason: 'Cần thêm thời gian tổng hợp báo giá NCC',
      });
    expect(extRes.status).toBe(201);
    expect(extRes.body.data.escalatedToDirector).toBe(true);
    const subtaskApprovalId = extRes.body.data.id as number;
    const parentApprovalId = extRes.body.data.escalatedParentApprovalId as number;

    const prematureApprove = await request(app)
      .post(`/api/v1/approvals/${subtaskApprovalId}/approve`)
      .set('Authorization', `Bearer ${kdLead2.token}`)
      .send({ reviewerComment: 'Thử duyệt trước' });
    expect(prematureApprove.status).toBe(400);
    expect(prematureApprove.body.error.code).toBe('WAITING_PARENT_ESCALATION');

    await request(app)
      .post(`/api/v1/approvals/${parentApprovalId}/approve`)
      .set('Authorization', `Bearer ${sssDirector.token}`)
      .send({ reviewerComment: 'Đồng ý gia hạn công việc cha' })
      .expect(200);

    await request(app)
      .post(`/api/v1/approvals/${subtaskApprovalId}/approve`)
      .set('Authorization', `Bearer ${kdLead2.token}`)
      .send({ reviewerComment: 'Đã duyệt gia hạn subtask' })
      .expect(200);

    // Completing subtask must NOT auto-complete parent task
    await request(app).post(`/api/v1/subtasks/${subtaskId}/accept`).set('Authorization', `Bearer ${kdEmp1.token}`).expect(200);
    await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/submit`)
      .set('Authorization', `Bearer ${kdEmp1.token}`)
      .send({ submissionNote: 'Xong báo giá' })
      .expect(200);
    await request(app)
      .post(`/api/v1/subtasks/${subtaskId}/approve`)
      .set('Authorization', `Bearer ${kdLead2.token}`)
      .send({ comment: 'Tốt' })
      .expect(200);

    const parentCheck = await request(app)
      .get(`/api/v1/tasks/${parentTaskId}`)
      .set('Authorization', `Bearer ${sssDirector.token}`);
    expect(parentCheck.body.data.status).not.toBe('COMPLETED');
  });

  it('Deadlines Dashboard & Reports Dashboard return valid metrics', async () => {
    const [deadlineDash, reportDash, perfReport] = await Promise.all([
      request(app).get('/api/v1/deadlines/dashboard').set('Authorization', `Bearer ${sssDirector.token}`),
      request(app).get('/api/v1/reports/dashboard').set('Authorization', `Bearer ${sssDirector.token}`),
      request(app).get('/api/v1/reports/performance').set('Authorization', `Bearer ${sssDirector.token}`),
    ]);

    expect(deadlineDash.status).toBe(200);
    expect(deadlineDash.body.data.summary).toBeDefined();
    expect(reportDash.status).toBe(200);
    expect(reportDash.body.data.roleView).toBe('DIRECTOR');
    expect(perfReport.status).toBe(200);
    expect(perfReport.body.data.summary).toBeDefined();
  });
});
