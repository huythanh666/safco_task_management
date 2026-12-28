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
import { RealtimeHub } from '../realtime/realtime.service';
import { assertCanViewTask, canManageDepartmentTask, isExecutive } from '../tasks/task.policy';
import { RecurringTaskService } from '../tasks/recurring.service';
import { TasksRepository } from '../tasks/tasks.repository';
import { ZaloService } from '../zalo/zalo.service';
import { FileReviewService, FileReviewStatus } from './fileReview.service';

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

    const rows = await prisma.taskFile.findMany({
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
    const reviewMap = await FileReviewService.getReviewMapForFileIds(rows.map((r) => r.id));
    return rows.map((r) => ({
      ...r,
      review: reviewMap.get(r.id) ?? null,
    }));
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
            note:
              user.id !== task.mainAssigneeId &&
              user.id !== task.createdBy &&
              options.fileCategory === FileCategory.RESULT
                ? `Thành viên ${user.fullName} gửi ${rows.length} tệp kết quả (Chờ Trưởng nhóm duyệt): ${rows.map((r) => r.fileName).join(', ')}`
                : `Tải lên ${rows.length} tệp (${options.fileCategory}): ${rows.map((r) => r.fileName).join(', ')}`,
          },
        });

        const requiresLeadApproval =
          user.id !== task.mainAssigneeId &&
          user.id !== task.createdBy &&
          options.fileCategory === FileCategory.RESULT;

        if (requiresLeadApproval) {
          // Notify ONLY the Task Team Lead first — boss only receives after Lead approves!
          await NotificationsService.create(
            {
              userId: task.mainAssigneeId,
              taskId,
              subtaskId: options.subtaskId ?? null,
              type: NotificationType.NEW_ATTACHMENT,
              title: `Chờ Trưởng nhóm duyệt tệp kết quả: ${task.taskCode}`,
              body: `Thành viên ${user.fullName} vừa gửi ${rows.length} tệp kết quả (${rows.map((r) => r.fileName).join(', ')}). Vui lòng kiểm tra và phê duyệt trước khi nộp lên cấp trên.`,
            },
            tx
          );
        } else {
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
        }

        return rows;
      });

      const requiresLeadApproval =
        user.id !== task.mainAssigneeId &&
        user.id !== task.createdBy &&
        options.fileCategory === FileCategory.RESULT;

      const enrichedFiles = [];
      for (const f of createdFiles) {
        if (requiresLeadApproval) {
          const review = await FileReviewService.setReview(
            {
              fileId: f.id,
              taskId,
              status: 'PENDING_LEAD_APPROVAL',
            },
            user.id
          );
          enrichedFiles.push({ ...f, review });
        } else {
          enrichedFiles.push({ ...f, review: null });
        }
      }

      if (requiresLeadApproval) {
        await ZaloService.dispatchForUser({
          userId: task.mainAssigneeId,
          text: `SAFCO - CHỜ TRƯỞNG NHÓM DUYỆT FILE KẾT QUẢ\n\nThành viên ${user.fullName} vừa gửi tệp kết quả tại công việc ${task.taskCode}: "${task.title}".\nTệp: ${createdFiles.map((f) => f.fileName).join(', ')}\n\nVui lòng đăng nhập kiểm tra và phê duyệt trước khi nộp lên cấp trên.`,
        });
      }

      await AuditService.log({
        actorId: user.id,
        action: 'FILE_UPLOADED',
        resourceType: 'TaskFile',
        resourceId: createdFiles.map((f) => f.id).join(','),
        ipAddress: options.ipAddress,
        userAgent: options.userAgent,
        requestId: options.requestId,
        metadata: {
          taskId,
          count: createdFiles.length,
          category: options.fileCategory,
          requiresLeadApproval,
        },
      });

      if (requiresLeadApproval) {
        // Only notify group members & Task Lead while waiting for Lead approval (not boss yet!)
        const groupMemberIds = Array.from(
          new Set([task.mainAssigneeId, ...task.assignees.map((a) => a.userId)])
        );
        await RealtimeHub.emitTaskEvent({
          taskId,
          event: 'task:updated',
          onlyUserIds: groupMemberIds,
          includeExecutives: false,
          payload: {
            taskCode: task.taskCode,
            taskTitle: task.title,
            action: 'FILE_UPLOADED_PENDING_LEAD',
            actorId: user.id,
            actorName: user.fullName,
            summary: `${user.fullName} gửi tệp kết quả chờ Trưởng nhóm duyệt tại ${task.taskCode}`,
          },
        });
      } else {
        await RealtimeHub.emitTaskEvent({
          taskId,
          event: 'task:updated',
          payload: {
            taskCode: task.taskCode,
            taskTitle: task.title,
            action: 'FILE_UPLOADED',
            actorId: user.id,
            actorName: user.fullName,
            summary: `${user.fullName} vừa tải lên ${createdFiles.length} tệp tại ${task.taskCode}`,
          },
        });
      }

      return enrichedFiles;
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

  static async reviewFile(
    user: AuthUser,
    fileId: number,
    input: { decision: 'APPROVE' | 'REJECT'; note?: string },
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    const file = await prisma.taskFile.findFirst({
      where: { id: fileId, deletedAt: null },
      include: {
        task: {
          include: {
            assignees: { select: { userId: true } },
          },
        },
        uploader: { select: { id: true, fullName: true } },
      },
    });
    if (!file) throw new NotFoundError('Không tìm thấy tệp đính kèm.');

    const isTaskLead = file.task.mainAssigneeId === user.id;
    if (!isTaskLead && !isExecutive(user)) {
      throw new ForbiddenError('Chỉ Trưởng nhóm phụ trách công việc này mới có quyền phê duyệt tệp kết quả của thành viên.');
    }

    const trimmedNote = input.note?.trim() || null;
    if (input.decision === 'REJECT' && (!trimmedNote || trimmedNote.length < 3)) {
      throw new BadRequestError('Vui lòng nhập lý do yêu cầu chỉnh sửa tệp (tối thiểu 3 ký tự).');
    }

    const nextStatus: FileReviewStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const review = await FileReviewService.setReview(
      {
        fileId: file.id,
        taskId: file.taskId,
        status: nextStatus,
        reviewedBy: user.id,
        reviewerName: user.fullName,
        reviewedAt: new Date().toISOString(),
        reviewNote: trimmedNote,
      },
      user.id
    );

    await prisma.$transaction(async (tx) => {
      await tx.taskHistory.create({
        data: {
          taskId: file.taskId,
          subtaskId: file.subtaskId,
          actorId: user.id,
          actionType: input.decision === 'APPROVE' ? TaskHistoryAction.APPROVED : TaskHistoryAction.REVISION_REQUESTED,
          fieldName: 'fileReview',
          newValue: { fileId: file.id, fileName: file.fileName, status: nextStatus, note: trimmedNote },
          note:
            input.decision === 'APPROVE'
              ? `Trưởng nhóm ${user.fullName} đã phê duyệt tệp kết quả "${file.fileName}"${trimmedNote ? ` (${trimmedNote})` : ''}`
              : `Trưởng nhóm ${user.fullName} yêu cầu gửi lại tệp kết quả "${file.fileName}": ${trimmedNote}`,
        },
      });

      if (file.uploadedBy !== user.id) {
        await NotificationsService.create(
          {
            userId: file.uploadedBy,
            taskId: file.taskId,
            subtaskId: file.subtaskId,
            type: input.decision === 'APPROVE' ? NotificationType.TASK_APPROVED : NotificationType.REVISION_REQUESTED,
            title:
              input.decision === 'APPROVE'
                ? `Trưởng nhóm đã duyệt tệp: ${file.task.taskCode}`
                : `Trưởng nhóm yêu cầu sửa tệp: ${file.task.taskCode}`,
            body:
              input.decision === 'APPROVE'
                ? `Trưởng nhóm ${user.fullName} đã phê duyệt tệp kết quả "${file.fileName}" tại công việc "${file.task.title}".`
                : `Trưởng nhóm ${user.fullName} yêu cầu chỉnh sửa tệp "${file.fileName}": ${trimmedNote}`,
          },
          tx
        );
      }
    });

    if (file.uploadedBy !== user.id) {
      await ZaloService.dispatchForUser({
        userId: file.uploadedBy,
        text:
          input.decision === 'APPROVE'
            ? `SAFCO - TRƯỞNG NHÓM ĐÃ DUYỆT FILE KẾT QUẢ\n\nTrưởng nhóm ${user.fullName} đã phê duyệt tệp "${file.fileName}" tại công việc ${file.task.taskCode}: "${file.task.title}".`
            : `SAFCO - YÊU CẦU CHỈNH SỬA FILE KẾT QUẢ\n\nTrưởng nhóm ${user.fullName} yêu cầu gửi lại tệp "${file.fileName}" tại công việc ${file.task.taskCode}: "${file.task.title}".\nLý do: ${trimmedNote}`,
      });
    }

    await AuditService.log({
      actorId: user.id,
      action: input.decision === 'APPROVE' ? 'FILE_LEAD_APPROVED' : 'FILE_LEAD_REJECTED',
      resourceType: 'TaskFile',
      resourceId: file.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
      metadata: { taskId: file.taskId, fileName: file.fileName, decision: input.decision, note: trimmedNote },
    });

    await RealtimeHub.emitTaskEvent({
      taskId: file.taskId,
      event: 'task:updated',
      onlyUserIds:
        input.decision === 'APPROVE'
          ? undefined
          : Array.from(new Set([file.uploadedBy, file.task.mainAssigneeId, ...file.task.assignees.map((a) => a.userId)])),
      includeExecutives: input.decision === 'APPROVE',
      payload: {
        taskCode: file.task.taskCode,
        taskTitle: file.task.title,
        action: input.decision === 'APPROVE' ? 'FILE_LEAD_APPROVED' : 'FILE_LEAD_REJECTED',
        actorId: user.id,
        actorName: user.fullName,
        summary:
          input.decision === 'APPROVE'
            ? `Trưởng nhóm ${user.fullName} đã phê duyệt tệp "${file.fileName}" tại ${file.task.taskCode}`
            : `Trưởng nhóm ${user.fullName} yêu cầu sửa tệp "${file.fileName}" tại ${file.task.taskCode}`,
      },
    });

    return { fileId: file.id, review };
  }
}
