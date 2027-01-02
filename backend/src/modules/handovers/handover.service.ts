import {
  HierarchyLevel,
  NotificationType,
  Prisma,
  TaskAssigneeRole,
  TaskHistoryAction,
  TaskStatus,
} from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeHub } from '../realtime/realtime.service';
import { isDepartmentLead, isExecutive } from '../tasks/task.policy';
import { ZaloService } from '../zalo/zalo.service';
import { HANDOVER_REASON_LABELS, HandoverReasonType } from './handover.schema';
import { WorkloadService } from './workload.service';

const INCOMPLETE_STATUSES: TaskStatus[] = [
  TaskStatus.NEW,
  TaskStatus.PENDING_ACCEPTANCE,
  TaskStatus.ACCEPTED,
  TaskStatus.IN_PROGRESS,
  TaskStatus.WAITING,
  TaskStatus.SUBMITTED,
  TaskStatus.REVISION_REQUIRED,
];

const HANDOVER_CATEGORY = 'TASK_HANDOVERS';

export interface HandoverRecord {
  id: string;
  handoverCode: string;
  fromUser: { id: number; employeeCode: string; fullName: string; departmentName: string };
  toUser: { id: number; employeeCode: string; fullName: string; departmentName: string };
  performedBy: { id: number; employeeCode: string; fullName: string };
  reasonType: HandoverReasonType;
  reasonLabel: string;
  reasonNote: string;
  transferredTasks: Array<{
    id: number;
    taskCode: string;
    title: string;
    status: TaskStatus;
    role: 'MAIN' | 'COLLABORATOR';
  }>;
  transferredSubtasks: Array<{
    id: number;
    subtaskCode: string;
    title: string;
    parentTaskId: number;
    status: TaskStatus;
  }>;
  totalTransferred: number;
  createdAt: string;
}

export class HandoverService {
  private static assertManagerCanHandover(user: AuthUser, targetDeptIds: number[]) {
    if (isExecutive(user)) return;
    if (!isDepartmentLead(user)) {
      throw new ForbiddenError('Chỉ Quản lý / Trưởng nhóm hoặc Ban điều hành mới có quyền chuyển giao công việc.');
    }
    const inLedDept = targetDeptIds.some((did) => user.ledDepartmentIds.includes(did));
    if (!inLedDept && targetDeptIds.length > 0) {
      throw new ForbiddenError('Bạn chỉ có thể chuyển giao công việc của nhân sự thuộc phòng ban bạn phụ trách.');
    }
  }

  static async getPendingWorkForUser(actor: AuthUser, userId: number) {
    const targetUser = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: {
        departmentMembers: {
          orderBy: { isPrimary: 'desc' },
          include: { department: { select: { id: true, name: true } } },
        },
      },
    });
    if (!targetUser) throw new NotFoundError('Không tìm thấy nhân sự.');

    const targetDeptIds = targetUser.departmentMembers.map((dm) => dm.departmentId);
    this.assertManagerCanHandover(actor, targetDeptIds);

    const [mainTasks, collabLinks, subtasks] = await Promise.all([
      prisma.task.findMany({
        where: {
          deletedAt: null,
          status: { in: INCOMPLETE_STATUSES },
          mainAssigneeId: userId,
        },
        orderBy: { currentDeadline: 'asc' },
        select: {
          id: true,
          taskCode: true,
          title: true,
          status: true,
          priority: true,
          progressPercent: true,
          currentDeadline: true,
          assignedDepartment: { select: { id: true, name: true } },
        },
      }),
      prisma.taskAssignee.findMany({
        where: {
          userId,
          assigneeRole: TaskAssigneeRole.COLLABORATOR,
          task: {
            deletedAt: null,
            status: { in: INCOMPLETE_STATUSES },
            mainAssigneeId: { not: userId },
          },
        },
        include: {
          task: {
            select: {
              id: true,
              taskCode: true,
              title: true,
              status: true,
              priority: true,
              progressPercent: true,
              currentDeadline: true,
              assignedDepartment: { select: { id: true, name: true } },
            },
          },
        },
      }),
      prisma.taskSubtask.findMany({
        where: {
          deletedAt: null,
          status: { in: INCOMPLETE_STATUSES },
          assignedTo: userId,
        },
        orderBy: { currentDeadline: 'asc' },
        select: {
          id: true,
          subtaskCode: true,
          title: true,
          parentTaskId: true,
          status: true,
          priority: true,
          progressPercent: true,
          currentDeadline: true,
          parentTask: { select: { taskCode: true, title: true } },
        },
      }),
    ]);

    const tasks = [
      ...mainTasks.map((t) => ({ ...t, role: 'MAIN' as const })),
      ...collabLinks.map((c) => ({ ...c.task, role: 'COLLABORATOR' as const })),
    ];

    return {
      user: {
        id: targetUser.id,
        employeeCode: targetUser.employeeCode,
        fullName: targetUser.fullName,
        jobTitle: targetUser.jobTitle,
        departmentName: targetUser.departmentMembers[0]?.department?.name ?? 'Chưa phân phòng ban',
      },
      tasks,
      subtasks,
      totalIncomplete: tasks.length + subtasks.length,
    };
  }

  static async executeHandover(
    actor: AuthUser,
    input: {
      fromUserId: number;
      toUserId: number;
      reasonType: HandoverReasonType;
      reasonNote: string;
      taskIds?: number[];
      subtaskIds?: number[];
      transferAll?: boolean;
    },
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ): Promise<{ record: HandoverRecord; overloadWarning?: { isOverloaded: boolean; totalIncomplete: number; message?: string } }> {
    if (input.fromUserId === input.toUserId) {
      throw new BadRequestError('Người bàn giao và người tiếp nhận không được trùng nhau.');
    }

    const [fromUser, toUser] = await Promise.all([
      prisma.user.findFirst({
        where: { id: input.fromUserId, deletedAt: null },
        include: {
          departmentMembers: {
            orderBy: { isPrimary: 'desc' },
            include: { department: { select: { id: true, name: true } } },
          },
        },
      }),
      prisma.user.findFirst({
        where: { id: input.toUserId, deletedAt: null, status: 'ACTIVE' },
        include: {
          departmentMembers: {
            orderBy: { isPrimary: 'desc' },
            include: { department: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

    if (!fromUser) throw new NotFoundError('Không tìm thấy nhân sự cần chuyển giao.');
    if (!toUser) throw new NotFoundError('Không tìm thấy nhân sự tiếp nhận hoặc tài khoản đang bị khóa.');
    if (toUser.hierarchyLevel === HierarchyLevel.SSS) {
      throw new BadRequestError('Không thể chuyển giao công việc lên tài khoản Ban điều hành (Tổng Giám Đốc).');
    }

    const fromDeptIds = fromUser.departmentMembers.map((dm) => dm.departmentId);
    this.assertManagerCanHandover(actor, fromDeptIds);

    const pending = await this.getPendingWorkForUser(actor, input.fromUserId);
    const shouldTransferAll =
      input.transferAll || (!input.taskIds?.length && !input.subtaskIds?.length);

    const taskIdFilter = new Set(input.taskIds ?? []);
    const subtaskIdFilter = new Set(input.subtaskIds ?? []);

    const selectedTasks = shouldTransferAll
      ? pending.tasks
      : pending.tasks.filter((t) => taskIdFilter.has(t.id));
    const selectedSubtasks = shouldTransferAll
      ? pending.subtasks
      : pending.subtasks.filter((s) => subtaskIdFilter.has(s.id));

    if (selectedTasks.length === 0 && selectedSubtasks.length === 0) {
      throw new BadRequestError('Không có công việc chưa hoàn thành nào được chọn để chuyển giao.');
    }

    const reasonLabel = HANDOVER_REASON_LABELS[input.reasonType];
    const cleanNote = input.reasonNote.trim();
    const handoverId = crypto.randomUUID();
    const handoverCode = `BG-${Date.now().toString().slice(-6)}`;
    const nowIso = new Date().toISOString();

    const affectedCreatorIds = new Set<number>();

    await prisma.$transaction(async (tx) => {
      for (const t of selectedTasks) {
        const fullTask = await tx.task.findUnique({
          where: { id: t.id },
          select: { id: true, createdBy: true, mainAssigneeId: true, taskCode: true, title: true },
        });
        if (!fullTask) continue;
        affectedCreatorIds.add(fullTask.createdBy);

        if (t.role === 'MAIN') {
          await tx.task.update({
            where: { id: t.id },
            data: {
              mainAssigneeId: toUser.id,
              version: { increment: 1 },
            },
          });

          // Remove old main assignee entry and ensure new user has MAIN role
          await tx.taskAssignee.deleteMany({
            where: { taskId: t.id, userId: fromUser.id },
          });
          await tx.taskAssignee.upsert({
            where: { taskId_userId: { taskId: t.id, userId: toUser.id } },
            update: { assigneeRole: TaskAssigneeRole.MAIN, assignedBy: actor.id },
            create: {
              taskId: t.id,
              userId: toUser.id,
              assigneeRole: TaskAssigneeRole.MAIN,
              assignedBy: actor.id,
            },
          });

          // Redirect scheduled parent reminders to new assignee
          await tx.taskReminder.updateMany({
            where: { taskId: t.id, subtaskId: null, targetUserId: fromUser.id, status: 'SCHEDULED' },
            data: { targetUserId: toUser.id },
          });
        } else {
          // Collaborator handover
          await tx.taskAssignee.deleteMany({
            where: { taskId: t.id, userId: fromUser.id },
          });
          if (fullTask.mainAssigneeId !== toUser.id) {
            await tx.taskAssignee.upsert({
              where: { taskId_userId: { taskId: t.id, userId: toUser.id } },
              update: {},
              create: {
                taskId: t.id,
                userId: toUser.id,
                assigneeRole: TaskAssigneeRole.COLLABORATOR,
                assignedBy: actor.id,
              },
            });
          }
        }

        await tx.taskHistory.create({
          data: {
            taskId: t.id,
            actorId: actor.id,
            actionType: TaskHistoryAction.ASSIGNED,
            fieldName: 'handover',
            oldValue: { userId: fromUser.id, fullName: fromUser.fullName, role: t.role },
            newValue: {
              userId: toUser.id,
              fullName: toUser.fullName,
              role: t.role,
              handoverCode,
              reasonType: input.reasonType,
              reasonNote: cleanNote,
            },
            note: `[CHUYỂN GIAO ${handoverCode} — ${reasonLabel}] Chuyển giao từ ${fromUser.fullName} sang ${toUser.fullName}. Lý do: ${cleanNote}`,
          },
        });
      }

      for (const s of selectedSubtasks) {
        const fullSub = await tx.taskSubtask.findUnique({
          where: { id: s.id },
          select: { id: true, parentTaskId: true, assignedBy: true, reviewerId: true },
        });
        if (!fullSub) continue;
        affectedCreatorIds.add(fullSub.assignedBy);

        await tx.taskSubtask.update({
          where: { id: s.id },
          data: {
            assignedTo: toUser.id,
            version: { increment: 1 },
          },
        });

        await tx.taskReminder.updateMany({
          where: { subtaskId: s.id, targetUserId: fromUser.id, status: 'SCHEDULED' },
          data: { targetUserId: toUser.id },
        });

        await tx.taskHistory.create({
          data: {
            taskId: s.parentTaskId,
            subtaskId: s.id,
            actorId: actor.id,
            actionType: TaskHistoryAction.ASSIGNED,
            fieldName: 'handover',
            oldValue: { userId: fromUser.id, fullName: fromUser.fullName },
            newValue: {
              userId: toUser.id,
              fullName: toUser.fullName,
              handoverCode,
              reasonType: input.reasonType,
              reasonNote: cleanNote,
            },
            note: `[CHUYỂN GIAO ${handoverCode} — ${reasonLabel}] Chuyển việc con ${s.subtaskCode} từ ${fromUser.fullName} sang ${toUser.fullName}. Lý do: ${cleanNote}`,
          },
        });
      }

      const firstTaskId = selectedTasks[0]?.id ?? selectedSubtasks[0]?.parentTaskId ?? null;
      const totalCount = selectedTasks.length + selectedSubtasks.length;
      const codePreview = [
        ...selectedTasks.map((t) => t.taskCode),
        ...selectedSubtasks.map((s) => s.subtaskCode),
      ]
        .slice(0, 5)
        .join(', ');

      const notifList: Array<{
        userId: number;
        taskId?: number | null;
        type: NotificationType;
        title: string;
        body: string;
      }> = [
        {
          userId: toUser.id,
          taskId: firstTaskId,
          type: NotificationType.TASK_ASSIGNED,
          title: `Nhận bàn giao ${totalCount} công việc (${handoverCode})`,
          body: `${actor.fullName} đã chuyển giao ${totalCount} công việc chưa hoàn thành (${codePreview}${totalCount > 5 ? '...' : ''}) từ ${fromUser.fullName} sang bạn. Lý do (${reasonLabel}): ${cleanNote}`,
        },
        {
          userId: fromUser.id,
          taskId: firstTaskId,
          type: NotificationType.TASK_ASSIGNED,
          title: `Đã chuyển giao ${totalCount} công việc (${handoverCode})`,
          body: `${actor.fullName} đã chuyển giao ${totalCount} công việc chưa hoàn thành của bạn sang ${toUser.fullName}. Lý do (${reasonLabel}): ${cleanNote}`,
        },
      ];

      for (const creatorId of affectedCreatorIds) {
        if (creatorId !== actor.id && creatorId !== fromUser.id && creatorId !== toUser.id) {
          notifList.push({
            userId: creatorId,
            taskId: firstTaskId,
            type: NotificationType.TASK_ASSIGNED,
            title: `Thông báo chuyển giao công việc (${handoverCode})`,
            body: `${actor.fullName} đã chuyển giao công việc từ ${fromUser.fullName} sang ${toUser.fullName} (${reasonLabel}: ${cleanNote}).`,
          });
        }
      }

      await NotificationsService.createMany(notifList, tx);
    });

    const record: HandoverRecord = {
      id: handoverId,
      handoverCode,
      fromUser: {
        id: fromUser.id,
        employeeCode: fromUser.employeeCode,
        fullName: fromUser.fullName,
        departmentName: fromUser.departmentMembers[0]?.department?.name ?? 'Chưa phân phòng ban',
      },
      toUser: {
        id: toUser.id,
        employeeCode: toUser.employeeCode,
        fullName: toUser.fullName,
        departmentName: toUser.departmentMembers[0]?.department?.name ?? 'Chưa phân phòng ban',
      },
      performedBy: {
        id: actor.id,
        employeeCode: actor.employeeCode,
        fullName: actor.fullName,
      },
      reasonType: input.reasonType,
      reasonLabel,
      reasonNote: cleanNote,
      transferredTasks: selectedTasks.map((t) => ({
        id: t.id,
        taskCode: t.taskCode,
        title: t.title,
        status: t.status,
        role: t.role,
      })),
      transferredSubtasks: selectedSubtasks.map((s) => ({
        id: s.id,
        subtaskCode: s.subtaskCode,
        title: s.title,
        parentTaskId: s.parentTaskId,
        status: s.status,
      })),
      totalTransferred: selectedTasks.length + selectedSubtasks.length,
      createdAt: nowIso,
    };

    // Persist permanent handover audit record in system_settings (category TASK_HANDOVERS)
    await prisma.systemSetting.create({
      data: {
        settingKey: `handover_${Date.now()}_${handoverId.slice(0, 8)}`,
        settingValue: record as unknown as Prisma.InputJsonValue,
        category: HANDOVER_CATEGORY,
        description: `Bàn giao ${record.handoverCode}: ${fromUser.fullName} -> ${toUser.fullName} (${record.totalTransferred} việc)`,
        updatedBy: actor.id,
      },
    });

    await AuditService.log({
      actorId: actor.id,
      action: 'TASK_HANDOVER_EXECUTED',
      resourceType: 'TaskHandover',
      resourceId: handoverCode,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
      metadata: {
        fromUserId: fromUser.id,
        toUserId: toUser.id,
        reasonType: input.reasonType,
        reasonNote: cleanNote,
        taskIds: selectedTasks.map((t) => t.id),
        subtaskIds: selectedSubtasks.map((s) => s.id),
      },
    });

    // Zalo Bot notifications
    const summaryCodes = [
      ...selectedTasks.map((t) => `${t.taskCode}: ${t.title}`),
      ...selectedSubtasks.map((s) => `${s.subtaskCode}: ${s.title}`),
    ]
      .slice(0, 5)
      .join('\n- ');

    await ZaloService.dispatchForUser({
      userId: toUser.id,
      text: `SAFCO - THÔNG BÁO BÀN GIAO CÔNG VIỆC (${handoverCode})\n\n${actor.fullName} đã chuyển giao ${record.totalTransferred} công việc chưa hoàn thành từ ${fromUser.fullName} sang bạn.\nLý do: ${reasonLabel} — ${cleanNote}\n\nDanh sách:\n- ${summaryCodes}${record.totalTransferred > 5 ? `\n... và ${record.totalTransferred - 5} việc khác` : ''}\n\nVui lòng đăng nhập hệ thống SAFCO Giao Việc để tiếp nhận xử lý.`,
    });

    // Realtime SSE updates
    const affectedTaskIds = Array.from(
      new Set([...selectedTasks.map((t) => t.id), ...selectedSubtasks.map((s) => s.parentTaskId)])
    );
    if (affectedTaskIds[0]) {
      await RealtimeHub.emitTaskEvent({
        taskId: affectedTaskIds[0],
        event: 'task:assigned',
        extraUserIds: [fromUser.id, toUser.id, ...Array.from(affectedCreatorIds)],
        payload: {
          taskCode: handoverCode,
          taskTitle: `Bàn giao ${record.totalTransferred} công việc`,
          action: 'HANDOVER',
          actorId: actor.id,
          actorName: actor.fullName,
          summary: `${actor.fullName} đã chuyển giao ${record.totalTransferred} công việc từ ${fromUser.fullName} sang ${toUser.fullName} (${reasonLabel})`,
        },
      });
    }

    // Check if recipient is now overloaded (>10 incomplete tasks)
    const overloadWarning = await WorkloadService.checkAndNotifyOverloadOnAssign({
      assigneeId: toUser.id,
      assignerId: actor.id,
      taskId: affectedTaskIds[0] ?? 0,
      workCode: handoverCode,
    });

    return { record, overloadWarning };
  }

  static async listHistory(
    actor: AuthUser,
    filters?: { fromUserId?: number; toUserId?: number; reasonType?: string; search?: string }
  ): Promise<HandoverRecord[]> {
    const rows = await prisma.systemSetting.findMany({
      where: { category: HANDOVER_CATEGORY },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });

    const exec = isExecutive(actor);
    let deptMemberIds: Set<number> | null = null;
    if (!exec) {
      const members = await prisma.departmentMember.findMany({
        where: { departmentId: { in: actor.ledDepartmentIds } },
        select: { userId: true },
      });
      deptMemberIds = new Set([actor.id, ...members.map((m) => m.userId)]);
    }

    const records: HandoverRecord[] = [];
    const normSearch = filters?.search?.trim().toLowerCase() ?? '';

    for (const row of rows) {
      const rec = row.settingValue as unknown as HandoverRecord;
      if (!rec || !rec.handoverCode) continue;

      if (
        deptMemberIds &&
        !deptMemberIds.has(rec.fromUser.id) &&
        !deptMemberIds.has(rec.toUser.id) &&
        rec.performedBy.id !== actor.id
      ) {
        continue;
      }

      if (filters?.fromUserId && rec.fromUser.id !== filters.fromUserId) continue;
      if (filters?.toUserId && rec.toUser.id !== filters.toUserId) continue;
      if (filters?.reasonType && rec.reasonType !== filters.reasonType) continue;

      if (normSearch) {
        const hay = `${rec.handoverCode} ${rec.fromUser.fullName} ${rec.toUser.fullName} ${rec.reasonLabel} ${rec.reasonNote} ${rec.transferredTasks.map((t) => t.taskCode).join(' ')}`.toLowerCase();
        if (!hay.includes(normSearch)) continue;
      }

      records.push(rec);
    }

    return records;
  }
}
