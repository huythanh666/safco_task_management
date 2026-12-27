import { TaskStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';
import {
  computeDeadlineState,
  computeIsAtRisk,
  computeIsOverdue,
  getVnDayBoundsUtc,
} from '../../utils/date';
import { buildTaskScopeWhere } from '../tasks/task.policy';

export class DeadlinesService {
  static async getDashboard(user: AuthUser) {
    const scopeWhere = buildTaskScopeWhere(user);
    const now = new Date();
    const { startUtc: todayStart, endUtc: todayEnd } = getVnDayBoundsUtc(now);
    const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const in3d = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

    const activeTasks = await prisma.task.findMany({
      where: {
        AND: [
          scopeWhere,
          { status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] } },
        ],
      },
      include: {
        mainAssignee: { select: { id: true, employeeCode: true, fullName: true } },
        assignedDepartment: { select: { id: true, code: true, name: true } },
      },
      orderBy: { currentDeadline: 'asc' },
    });

    const enriched = activeTasks.map((t) => ({
      ...t,
      isOverdue: computeIsOverdue(t.currentDeadline, t.status, now),
      deadlineState: computeDeadlineState(t.currentDeadline, t.status, now),
      isAtRisk: computeIsAtRisk(t.startDate, t.currentDeadline, t.progressPercent, t.status, now),
    }));

    const dueToday = enriched.filter(
      (t) => t.currentDeadline >= todayStart && t.currentDeadline <= todayEnd
    );
    const dueWithin24h = enriched.filter(
      (t) => t.currentDeadline >= now && t.currentDeadline <= in24h
    );
    const dueWithin3Days = enriched.filter(
      (t) => t.currentDeadline >= now && t.currentDeadline <= in3d
    );
    const overdue = enriched.filter((t) => t.isOverdue);
    const awaitingAcceptance = enriched.filter(
      (t) => t.status === TaskStatus.PENDING_ACCEPTANCE || t.status === TaskStatus.NEW
    );
    const awaitingApproval = enriched.filter((t) => t.status === TaskStatus.SUBMITTED);
    const atRisk = enriched.filter((t) => t.isAtRisk);

    return {
      summary: {
        dueToday: dueToday.length,
        dueWithin24h: dueWithin24h.length,
        dueWithin3Days: dueWithin3Days.length,
        overdue: overdue.length,
        awaitingAcceptance: awaitingAcceptance.length,
        awaitingApproval: awaitingApproval.length,
        atRisk: atRisk.length,
      },
      dueToday,
      dueWithin24h,
      dueWithin3Days,
      overdue,
      awaitingAcceptance,
      awaitingApproval,
      atRisk,
    };
  }

  static listHolidays() {
    return prisma.holiday.findMany({ orderBy: { holidayDate: 'asc' } });
  }

  static createHoliday(input: { holidayDate: string; name: string; isRecurring?: boolean }, actorId: number) {
    return prisma.holiday.create({
      data: {
        holidayDate: new Date(`${input.holidayDate}T00:00:00.000Z`),
        name: input.name,
        isRecurring: input.isRecurring ?? false,
        createdBy: actorId,
      },
    });
  }

  static deleteHoliday(id: number) {
    return prisma.holiday.delete({ where: { id } });
  }
}
