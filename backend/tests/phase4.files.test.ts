import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeReminderQueue } from '../src/jobs/reminder.queue';
import { getStorageProvider } from '../src/providers/storage.provider';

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

// Valid minimal magic-byte buffers
const VALID_PDF_BUF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const VALID_PNG_BUF = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const FAKE_EXE_AS_PDF = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]); // MZ header
const EICAR_TXT_BUF = Buffer.from(
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
);

describe('Phase 4 File Management & Security Integration Tests', () => {
  let director: { token: string; userId: number };
  let emp1: { token: string; userId: number };
  let emp2: { token: string; userId: number };
  let taskId: number;
  const storedPathsToClean: string[] = [];

  beforeAll(async () => {
    director = await loginAs('lehoanggiang@safco.vn');
    emp1 = await loginAs('votruonglam@safco.vn');
    emp2 = await loginAs('nguyenhuynhlam@safco.vn');

    const res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${director.token}`)
      .send({
        title: 'Task kiểm thử quản lý file bảo mật',
        assignmentType: 'DIRECT',
        mainAssigneeId: emp1.userId,
        priority: 'HIGH',
        deadline: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      });
    expect(res.status).toBe(201);
    taskId = res.body.data.id;
  });

  afterAll(async () => {
    const storage = getStorageProvider();
    for (const p of storedPathsToClean) {
      await storage.delete(p);
    }
    if (taskId) {
      await prisma.task.delete({ where: { id: taskId } });
    }
    await closeReminderQueue();
    await prisma.$disconnect();
  });

  it('uploads multiple valid files, downloads with auth, records audit log, and blocks IDOR', async () => {
    // 1. Director uploads valid PDF + PNG
    const uploadRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/files`)
      .set('Authorization', `Bearer ${director.token}`)
      .field('fileCategory', 'ASSIGNMENT')
      .attach('files', VALID_PDF_BUF, { filename: 'bao-cao-thang-12.pdf', contentType: 'application/pdf' })
      .attach('files', VALID_PNG_BUF, { filename: 'anh-minh-hoa.png', contentType: 'image/png' });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data).toHaveLength(2);
    const pdfFile = uploadRes.body.data[0];
    const pngFile = uploadRes.body.data[1];
    storedPathsToClean.push(pdfFile.storagePath, pngFile.storagePath);
    expect(pdfFile.mimeType).toBe('application/pdf');
    expect(pdfFile.scanStatus).toBe('CLEAN');
    expect(pdfFile.fileUrl).toBe(`/api/v1/files/${pdfFile.id}/download`);

    // 2. Assigned employee (emp1) CAN download the PDF and content matches byte-for-byte
    const dlRes = await request(app)
      .get(`/api/v1/files/${pdfFile.id}/download`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(dlRes.body as Buffer, VALID_PDF_BUF)).toBe(0);

    // Verify FILE_DOWNLOADED audit log was created
    const auditLog = await prisma.auditLog.findFirst({
      where: { action: 'FILE_DOWNLOADED', resourceId: String(pdfFile.id), actorId: emp1.userId },
    });
    expect(auditLog).toBeTruthy();

    // 3. Anti-IDOR: Unauthorized employee (emp2) CANNOT download, list, upload, or delete
    await request(app)
      .get(`/api/v1/files/${pdfFile.id}/download`)
      .set('Authorization', `Bearer ${emp2.token}`)
      .expect(403);

    await request(app)
      .post(`/api/v1/tasks/${taskId}/files`)
      .set('Authorization', `Bearer ${emp2.token}`)
      .field('fileCategory', 'PROGRESS')
      .attach('files', VALID_PDF_BUF, 'unauth.pdf')
      .expect(403);

    await request(app)
      .delete(`/api/v1/files/${pdfFile.id}`)
      .set('Authorization', `Bearer ${emp2.token}`)
      .expect(403);

    // 4. Unauthenticated request cannot download
    await request(app).get(`/api/v1/files/${pdfFile.id}/download`).expect(401);

    // 5. Director soft-deletes PNG file -> download returns 404
    await request(app)
      .delete(`/api/v1/files/${pngFile.id}`)
      .set('Authorization', `Bearer ${director.token}`)
      .expect(200);

    await request(app)
      .get(`/api/v1/files/${pngFile.id}/download`)
      .set('Authorization', `Bearer ${director.token}`)
      .expect(404);
  });

  it('rejects spoofed executable disguised as .pdf (magic-bytes check)', async () => {
    const res = await request(app)
      .post(`/api/v1/tasks/${taskId}/files`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .field('fileCategory', 'RESULT')
      .attach('files', FAKE_EXE_AS_PDF, { filename: 'trojan.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_FILE_SIGNATURE');
  });

  it('rejects file containing EICAR malware signature', async () => {
    const res = await request(app)
      .post(`/api/v1/tasks/${taskId}/files`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .field('fileCategory', 'RESULT')
      .attach('files', EICAR_TXT_BUF, { filename: 'infected.txt', contentType: 'text/plain' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALWARE_DETECTED');
  });

  it('rejects unsupported executable extension .exe', async () => {
    const res = await request(app)
      .post(`/api/v1/tasks/${taskId}/files`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .field('fileCategory', 'RESULT')
      .attach('files', FAKE_EXE_AS_PDF, 'installer.exe');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
  });
});
