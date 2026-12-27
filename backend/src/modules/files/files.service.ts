import {
  FileCategory,
  FileScanStatus,
  NotificationType,
  TaskHistoryAction,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { getStorageProvider } from '../../providers/storage.provider';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { sanitizeOriginalFileName, validateUploadedFile } from '../../utils/fileValidator';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { assertCanViewTask, canManageDepartmentTask, isExecutive } from '../tasks/task.policy';
import { RecurringTaskService } from '../tasks/recurring.service';
import { TasksRepository } from '../tasks/tasks.repository';

export interface UploadedFilePayload {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export class FilesService {
  static async listByTask(user: AuthUser, taskId: number, subtaskId?: number) {
    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    return prisma.taskFile.findMany({
      where: {
        taskId,
        ...(subtaskId ? { subtaskId } : {}),
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      include: {
        uploader: { select: { id: true, employeeCode: true, fullName: true, email: true } },
        subtask: { select: { id: true, subtaskCode: true, title: true } },
      },
    });
  }

  static async upload(
    user: AuthUser,
    taskId: number,
    files: UploadedFilePayload[],
    options: {
      fileCategory: FileCategory;
      subtaskId?: number | null;
      commentId?: number | null;
      ipAddress?: string;
      userAgent?: string;
      requestId?: string;
    }
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestError('Vui lòng chọn ít nhất một tệp để tải lên.', 'NO_FILES_PROVIDED');
    }

    const task = await TasksRepository.findByIdBasic(taskId);
    if (!task) throw new NotFoundError('Không tìm thấy công việc.');
    assertCanViewTask(user, task);

    if (options.subtaskId) {
      const sub = await prisma.taskSubtask.findFirst({
        where: { id: options.subtaskId, parentTaskId: taskId, deletedAt: null },
      });
      if (!sub) throw new BadRequestError('Công việc con không thuộc công việc này.');
    }

    // Validate ALL files (extension, size, malware scan, magic bytes) BEFORE storing any
    const validated = files.map((f) => ({
      file: f,
      safeName: sanitizeOriginalFileName(f.originalname),
      info: validateUploadedFile(f.originalname, f.buffer),
    }));

    const storage = getStorageProvider();
    const savedOnDisk: Array<{
      safeName: string;
      size: number;
      mimeType: string;
      stored: Awaited<ReturnType<typeof storage.save>>;
    }> = [];

    const recurrence = await RecurringTaskService.getRule(taskId);
    const isRecurringWeekly = recurrence?.type === 'WEEKLY';

    try {
      for (const item of validated) {
        const stored = await storage.save(item.file.buffer, item.info.extension, {
          originalFileName: item.safeName,
          departmentCode: task.assignedDepartment?.code ?? null,
          taskCode: task.taskCode,
          taskTitle: task.title,
          fileCategory: options.fileCategory,
          isRecurringWeekly,
        });
        savedOnDisk.push({
          safeName: item.safeName,
          size: item.file.buffer.length,
          mimeType: item.info.detectedMime,
          stored,
        });
      }

      const createdFiles = await prisma.$transaction(async (tx) => {
        const rows: Array<{
          id: number;
          fileName: string;
          fileCategory: FileCategory;
          storagePath: string;
          mimeType: string;
          scanStatus: FileScanStatus;
          fileUrl: string;
          fileSize: bigint;
          createdAt: Date;
          uploader: { id: number; employeeCode: string; fullName: string };
        }> = [];
        for (const item of savedOnDisk) {
          const created = await tx.taskFile.create({
            data: {
              taskId,
              subtaskId: options.subtaskId ?? null,
              commentId: options.commentId ?? null,
              uploadedBy: user.id,
              fileName: item.safeName,
              storedName: item.stored.storedName,
              storageProvider: item.stored.provider,
              storagePath: item.stored.storagePath,
              fileUrl: '', // updated right after with its ID
              fileSize: BigInt(item.size),
              mimeType: item.mimeType,
              sha256Hash: item.stored.sha256Hash,
              scanStatus: FileScanStatus.CLEAN,
              fileCategory: options.fileCategory,
            },
          });

          const withUrl = await tx.taskFile.update({
            where: { id: created.id },
            data: { fileUrl: `/api/v1/files/${created.id}/download` },
            include: {
              uploader: { select: { id: true, employeeCode: true, fullName: true } },
            },
          });
          rows.push(withUrl);
        }

        await tx.taskHistory.create({
          data: {
            taskId,
            subtaskId: options.subtaskId ?? null,
            actorId: user.id,
            actionType: TaskHistoryAction.FILE_UPLOADED,
            newValue: rows.map((r) => ({ id: r.id, fileName: r.fileName, category: r.fileCategory })),
            note: `Tải lên ${rows.length} tệp (${options.fileCategory}): ${rows.map((r) => r.fileName).join(', ')}`,
          },
        });

        const recipients = new Set<number>([task.createdBy, task.mainAssigneeId]);
        recipients.delete(user.id);
        await NotificationsService.createMany(
          Array.from(recipients).map((uid) => ({
            userId: uid,
            taskId,
            subtaskId: options.subtaskId ?? null,
            type: NotificationType.NEW_ATTACHMENT,
            title: `Tệp đính kèm mới tại ${task.taskCode}`,
            body: `${user.fullName} đã tải lên ${rows.length} tệp: ${rows.map((r) => r.fileName).join(', ')}.`,
          })),
          tx
        );

        return rows;
      });

      await AuditService.log({
        actorId: user.id,
        action: 'FILE_UPLOADED',
        resourceType: 'TaskFile',
        resourceId: createdFiles.map((f) => f.id).join(','),
        ipAddress: options.ipAddress,
        userAgent: options.userAgent,
        requestId: options.requestId,
        metadata: { taskId, count: createdFiles.length, category: options.fileCategory },
      });

      return createdFiles;
    } catch (err) {
      // Rollback disk files if DB transaction fails
      for (const item of savedOnDisk) {
        await storage.delete(item.stored.storagePath);
      }
      throw err;
    }
  }

  static async getForDownload(
    user: AuthUser,
    fileId: number,
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    const file = await prisma.taskFile.findFirst({
      where: { id: fileId, deletedAt: null },
      include: {
        task: {
          include: {
            assignees: { select: { userId: true } },
            subtasks: { where: { deletedAt: null }, select: { assignedTo: true, deletedAt: true } },
          },
        },
      },
    });

    if (!file) throw new NotFoundError('Không tìm thấy tệp đính kèm.');
    assertCanViewTask(user, file.task);

    const storage = getStorageProvider();
    let stream;
    try {
      stream = await storage.getReadStream(file.storagePath);
    } catch {
      throw new NotFoundError('Tệp vật lý không tồn tại trên hệ thống lưu trữ.');
    }

    await AuditService.log({
      actorId: user.id,
      action: 'FILE_DOWNLOADED',
      resourceType: 'TaskFile',
      resourceId: file.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
      metadata: { taskId: file.taskId, fileName: file.fileName },
    });

    return {
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileSize: Number(file.fileSize),
      stream,
    };
  }

  static async softDelete(
    user: AuthUser,
    fileId: number,
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    const file = await prisma.taskFile.findFirst({
      where: { id: fileId, deletedAt: null },
      include: {
        task: {
          include: {
            assignees: { select: { userId: true } },
            subtasks: { where: { deletedAt: null }, select: { assignedTo: true, deletedAt: true } },
          },
        },
      },
    });
    if (!file) throw new NotFoundError('Không tìm thấy tệp đính kèm.');

    const canDelete =
      isExecutive(user) ||
      file.uploadedBy === user.id ||
      canManageDepartmentTask(user, file.task);

    if (!canDelete) {
      throw new ForbiddenError('Bạn không có quyền xóa tệp này.');
    }

    await prisma.$transaction([
      prisma.taskFile.update({
        where: { id: fileId },
        data: { deletedAt: new Date() },
      }),
      prisma.taskHistory.create({
        data: {
          taskId: file.taskId,
          subtaskId: file.subtaskId,
          actorId: user.id,
          actionType: TaskHistoryAction.FILE_DELETED,
          oldValue: { id: file.id, fileName: file.fileName, category: file.fileCategory },
          note: `Xóa tệp đính kèm: ${file.fileName}`,
        },
      }),
    ]);

    // Move soft-deleted file safely into Google Drive archive folder (04_THUNG_RAC_LUU_TRU)
    try {
      const storage = getStorageProvider();
      await storage.archiveToTrash(file.storagePath);
    } catch (err) {
      console.warn('[FilesService] Archive to trash skipped:', err);
    }

    await AuditService.log({
      actorId: user.id,
      action: 'FILE_DELETED',
      resourceType: 'TaskFile',
      resourceId: fileId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
      metadata: { taskId: file.taskId, fileName: file.fileName },
    });
  }
}
