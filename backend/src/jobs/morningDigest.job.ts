import { HierarchyLevel, Prisma, TaskStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { OVERLOAD_THRESHOLD } from '../modules/handovers/workload.service';
import { ZaloService } from '../modules/zalo/zalo.service';
import { computeIsOverdue, formatVnDateTime, getVnDayBoundsUtc } from '../utils/date';

const DIGEST_STATE_KEY = 'morning_digest_state';
const DIGEST_CATEGORY = 'AUTOMATION';

const INCOMPLETE_STATUSES: TaskStatus[] = [
  TaskStatus.NEW,
  TaskStatus.PENDING_ACCEPTANCE,
  TaskStatus.ACCEPTED,
  TaskStatus.IN_PROGRESS,
  TaskStatus.WAITING,
  TaskStatus.SUBMITTED,
  TaskStatus.REVISION_REQUIRED,
];

interface MorningDigestState {
  enabled: boolean;
  sendHourVn: number;
  lastSentDateVn: string | null;
  lastSentAt: string | null;
  lastSentCount: number;
}

function getVnDateParts(now = new Date()) {
  const vnMs = now.getTime() + 7 * 60 * 60 * 1000;
  const vn = new Date(vnMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const isoDate = `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}`;
  const displayDate = `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
  return {
    isoDate,
    displayDate,
    hour: vn.getUTCHours(),
    minute: vn.getUTCMinutes(),
  };
}

export class MorningDigestService {
  static async getState(): Promise<MorningDigestState> {
    const row = await prisma.systemSetting.findUnique({ where: { settingKey: DIGEST_STATE_KEY } });
    if (!row) {
      return {
        enabled: true,
        sendHourVn: 8,
        lastSentDateVn: null,
        lastSentAt: null,
        lastSentCount: 0,
      };
    }
    const raw = row.settingValue as Partial<MorningDigestState>;
    return {
      enabled: raw.enabled ?? true,
      sendHourVn: raw.sendHourVn ?? 8,
      lastSentDateVn: raw.lastSentDateVn ?? null,
      lastSentAt: raw.lastSentAt ?? null,
      lastSentCount: raw.lastSentCount ?? 0,
    };
  }

  static async saveState(state: MorningDigestState, actorId?: number) {
    await prisma.systemSetting.upsert({
      where: { settingKey: DIGEST_STATE_KEY },
      update: {
        settingValue: state as unknown as Prisma.InputJsonValue,
        category: DIGEST_CATEGORY,
        ...(actorId ? { updatedBy: actorId } : {}),
      },
      create: {
        settingKey: DIGEST_STATE_KEY,
        settingValue: state as unknown as Prisma.InputJsonValue,
        category: DIGEST_CATEGORY,
        description: 'Cấu hình và lịch sử gửi Báo cáo tổng hợp buổi sáng 08:00 qua Zalo Bot',
        ...(actorId ? { updatedBy: actorId } : {}),
      },
    });
  }

  static async buildDigestPayloads(now = new Date()) {
    const { displayDate, isoDate } = getVnDateParts(now);
    const { startUtc: todayStart, endUtc: todayEnd } = getVnDayBoundsUtc(now);
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const [activeTasks, activeSubtasks, linkedUsers] = await Promise.all([
      prisma.task.findMany({
        where: { deletedAt: null, status: { in: INCOMPLETE_STATUSES } },
        include: {
          mainAssignee: { select: { id: true, employeeCode: true, fullName: true } },
          assignedDepartment: { select: { id: true, name: true } },
        },
        orderBy: { currentDeadline: 'asc' },
      }),
      prisma.taskSubtask.findMany({
        where: { deletedAt: null, status: { in: INCOMPLETE_STATUSES } },
        select: { id: true, subtaskCode: true, title: true, assignedTo: true, currentDeadline: true, status: true },
      }),
      prisma.user.findMany({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          employeeZaloAccount: { isNot: null },
        },
        include: {
          employeeZaloAccount: true,
          userRoles: { include: { role: true } },
        },
      }),
    ]);

    // Company-wide executive metrics
    const overdueTasks = activeTasks.filter((t) => computeIsOverdue(t.currentDeadline, t.status, now));
    const dueTodayTasks = activeTasks.filter(
      (t) => t.currentDeadline >= todayStart && t.currentDeadline <= todayEnd
    );
    const awaitingApproval = activeTasks.filter((t) => t.status === TaskStatus.SUBMITTED);

    // Workload map to detect overloaded employees (>10 incomplete)
    const loadMap = new Map<number, { fullName: string; count: number }>();
    for (const t of activeTasks) {
      const cur = loadMap.get(t.mainAssigneeId) ?? { fullName: t.mainAssignee.fullName, count: 0 };
      cur.count += 1;
      loadMap.set(t.mainAssigneeId, cur);
    }
    for (const s of activeSubtasks) {
      const cur = loadMap.get(s.assignedTo);
      if (cur) cur.count += 1;
    }
    const overloadedList = Array.from(loadMap.values())
      .filter((x) => x.count > OVERLOAD_THRESHOLD)
      .sort((a, b) => b.count - a.count);

    const ceoMessageLines = [
      `SAFCO - BÁO CÁO ĐIỀU HÀNH BUỔI SÁNG (${displayDate})`,
      '',
      `• Tổng công việc đang triển khai: ${activeTasks.length} việc`,
      `• Đến hạn trong hôm nay: ${dueTodayTasks.length} việc`,
      `• Đang quá hạn deadline: ${overdueTasks.length} việc`,
      `• Chờ phê duyệt nghiệm thu: ${awaitingApproval.length} việc`,
      `• Nhân sự đang quá tải (>${OVERLOAD_THRESHOLD} việc): ${overloadedList.length} người`,
    ];
    if (overloadedList.length > 0) {
      ceoMessageLines.push(
        `  → Quá tải: ${overloadedList
          .slice(0, 4)
          .map((o) => `${o.fullName} (${o.count} việc)`)
          .join(', ')}`
      );
    }
    if (overdueTasks.length > 0) {
      ceoMessageLines.push('');
      ceoMessageLines.push('Top công việc quá hạn cần lưu ý:');
      for (const t of overdueTasks.slice(0, 5)) {
        ceoMessageLines.push(`- ${t.taskCode}: ${t.title} (${t.mainAssignee.fullName} — hạn ${formatVnDateTime(t.currentDeadline)})`);
      }
    }
    ceoMessageLines.push('');
    ceoMessageLines.push('Xem chi tiết tại hệ thống SAFCO Giao Việc.');
    const ceoSummaryText = ceoMessageLines.join('\n');

    const messages: Array<{
      userId: number;
      employeeCode: string;
      fullName: string;
      isExecutiveSummary: boolean;
      text: string;
    }> = [];

    for (const u of linkedUsers) {
      if (!u.employeeZaloAccount?.zaloUserId) continue;
      const isCeoOrExec = u.hierarchyLevel === HierarchyLevel.SSS || u.hierarchyLevel === HierarchyLevel.SS;
      if (isCeoOrExec) {
        messages.push({
          userId: u.id,
          employeeCode: u.employeeCode,
          fullName: u.fullName,
          isExecutiveSummary: true,
          text: ceoSummaryText,
        });
        continue;
      }

      const myTasks = activeTasks.filter((t) => t.mainAssigneeId === u.id);
      const mySubs = activeSubtasks.filter((s) => s.assignedTo === u.id);
      const totalMine = myTasks.length + mySubs.length;
      const myDueSoon =
        myTasks.filter((t) => t.currentDeadline >= now && t.currentDeadline <= next24h).length +
        mySubs.filter((s) => s.currentDeadline >= now && s.currentDeadline <= next24h).length;
      const myOverdue =
        myTasks.filter((t) => computeIsOverdue(t.currentDeadline, t.status, now)).length +
        mySubs.filter((s) => computeIsOverdue(s.currentDeadline, s.status, now)).length;
      const myPendingAccept =
        myTasks.filter((t) => t.status === TaskStatus.PENDING_ACCEPTANCE).length +
        mySubs.filter((s) => s.status === TaskStatus.PENDING_ACCEPTANCE).length;

      const lines = [
        `SAFCO - TỔNG HỢP CÔNG VIỆC SÁNG (${displayDate})`,
        `Xin chào ${u.fullName}!`,
        '',
        `• Tổng việc chưa hoàn thành: ${totalMine} việc`,
        `• Sắp đến hạn (trong 24h tới): ${myDueSoon} việc`,
        `• Đang quá hạn: ${myOverdue} việc`,
      ];
      if (myPendingAccept > 0) {
        lines.push(`• Chờ xác nhận tiếp nhận: ${myPendingAccept} việc`);
      }
      if (myTasks.length > 0) {
        lines.push('');
        lines.push('Ưu tiên xử lý gần nhất:');
        for (const t of myTasks.slice(0, 3)) {
          lines.push(`- ${t.taskCode}: ${t.title} (Hạn: ${formatVnDateTime(t.currentDeadline)})`);
        }
      } else if (totalMine === 0) {
        lines.push('Hôm nay bạn chưa có công việc tồn đọng nào. Chúc bạn ngày làm việc hiệu quả!');
      }

      messages.push({
        userId: u.id,
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        isExecutiveSummary: false,
        text: lines.join('\n'),
      });
    }

    return {
      isoDate,
      displayDate,
      ceoSummaryPreview: ceoSummaryText,
      stats: {
        totalActiveTasks: activeTasks.length,
        dueTodayCount: dueTodayTasks.length,
        overdueCount: overdueTasks.length,
        awaitingApprovalCount: awaitingApproval.length,
        overloadedEmployeesCount: overloadedList.length,
        linkedRecipientCount: messages.length,
      },
      messages,
    };
  }

  static async dispatchDailyDigest(options?: { force?: boolean; actorId?: number }) {
    const now = new Date();
    const { isoDate, hour } = getVnDateParts(now);
    const state = await this.getState();

    if (!options?.force) {
      if (!state.enabled) return { skipped: true, reason: 'DISABLED' };
      if (hour !== state.sendHourVn) return { skipped: true, reason: 'OUTSIDE_HOUR' };
      if (state.lastSentDateVn === isoDate) return { skipped: true, reason: 'ALREADY_SENT_TODAY' };
    }

    const built = await this.buildDigestPayloads(now);
    let sentCount = 0;

    for (const m of built.messages) {
      const log = await ZaloService.dispatchForUser({ userId: m.userId, text: m.text });
      if (log && log.status === 'SENT') sentCount += 1;
    }

    await this.saveState(
      {
        ...state,
        lastSentDateVn: isoDate,
        lastSentAt: now.toISOString(),
        lastSentCount: sentCount,
      },
      options?.actorId
    );

    return {
      skipped: false,
      dateVn: built.displayDate,
      totalRecipients: built.messages.length,
      sentCount,
      stats: built.stats,
    };
  }
}
