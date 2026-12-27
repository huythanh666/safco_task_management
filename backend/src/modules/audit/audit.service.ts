import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

export interface AuditLogInput {
  actorId?: number | null;
  action: string;
  resourceType: string;
  resourceId?: string | number | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

export class AuditService {
  static async log(input: AuditLogInput): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId != null ? String(input.resourceId) : null,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent?.slice(0, 500) ?? null,
          requestId: input.requestId ?? null,
          metadataJson: (input.metadata as Prisma.InputJsonValue | undefined) ?? Prisma.JsonNull,
        },
      });
    } catch (err) {
      console.error('[AuditService] Failed to write audit log:', err);
    }
  }

  static async list(filters: {
    page: number;
    limit: number;
    actorId?: number;
    action?: string;
    resourceType?: string;
    fromDate?: Date;
    toDate?: Date;
  }) {
    const where: Prisma.AuditLogWhereInput = {};
    if (filters.actorId) where.actorId = filters.actorId;
    if (filters.action) where.action = { contains: filters.action };
    if (filters.resourceType) where.resourceType = filters.resourceType;
    if (filters.fromDate || filters.toDate) {
      where.createdAt = {
        ...(filters.fromDate ? { gte: filters.fromDate } : {}),
        ...(filters.toDate ? { lte: filters.toDate } : {}),
      };
    }

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: {
          actor: { select: { id: true, employeeCode: true, fullName: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return { items, total };
  }

  static async getLoginHistory(filters: {
    page: number;
    limit: number;
    action?: string;
    userId?: number;
    search?: string;
    fromDate?: Date;
    toDate?: Date;
  }) {
    const AUTH_ACTIONS = [
      'AUTH_LOGIN_SUCCESS',
      'AUTH_LOGIN_FAILED',
      'AUTH_LOGOUT',
      'AUTH_PASSWORD_CHANGED',
      'AUTH_REFRESH_REUSE_DETECTED',
    ];

    const where: Prisma.AuditLogWhereInput = {
      action: filters.action && AUTH_ACTIONS.includes(filters.action) ? filters.action : { in: AUTH_ACTIONS },
    };

    if (filters.userId) where.actorId = filters.userId;
    if (filters.fromDate || filters.toDate) {
      where.createdAt = {
        ...(filters.fromDate ? { gte: filters.fromDate } : {}),
        ...(filters.toDate ? { lte: filters.toDate } : {}),
      };
    }
    if (filters.search) {
      const q = filters.search.trim();
      where.OR = [
        { ipAddress: { contains: q } },
        { userAgent: { contains: q } },
        { actor: { fullName: { contains: q } } },
        { actor: { employeeCode: { contains: q } } },
        { actor: { email: { contains: q } } },
      ];
    }

    const now = new Date();
    // Start of today in Asia/Ho_Chi_Minh (UTC+7)
    const vnNow = new Date(now.getTime() + 7 * 3600 * 1000);
    const startOfTodayUtc = new Date(
      Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate(), 0, 0, 0) - 7 * 3600 * 1000
    );
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

    const [items, total, loginsToday, failedToday, loginsLast7Days, todaySuccessActors, activeSessionsCount] =
      await Promise.all([
        prisma.auditLog.findMany({
          where,
          include: {
            actor: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                jobTitle: true,
                hierarchyLevel: true,
                email: true,
                lastLoginAt: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          skip: (filters.page - 1) * filters.limit,
          take: filters.limit,
        }),
        prisma.auditLog.count({ where }),
        prisma.auditLog.count({
          where: { action: 'AUTH_LOGIN_SUCCESS', createdAt: { gte: startOfTodayUtc } },
        }),
        prisma.auditLog.count({
          where: { action: 'AUTH_LOGIN_FAILED', createdAt: { gte: startOfTodayUtc } },
        }),
        prisma.auditLog.count({
          where: { action: 'AUTH_LOGIN_SUCCESS', createdAt: { gte: sevenDaysAgo } },
        }),
        prisma.auditLog.findMany({
          where: { action: 'AUTH_LOGIN_SUCCESS', createdAt: { gte: startOfTodayUtc }, actorId: { not: null } },
          distinct: ['actorId'],
          select: { actorId: true },
        }),
        prisma.refreshToken.count({
          where: { revokedAt: null, expiresAt: { gt: now } },
        }),
      ]);

    return {
      items,
      total,
      summary: {
        loginsToday,
        failedToday,
        loginsLast7Days,
        uniqueUsersToday: todaySuccessActors.length,
        activeSessionsCount,
      },
    };
  }

  static async listActiveSessions() {
    const now = new Date();
    return prisma.refreshToken.findMany({
      where: { revokedAt: null, expiresAt: { gt: now } },
      include: {
        user: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            jobTitle: true,
            hierarchyLevel: true,
            email: true,
            lastLoginAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  static async revokeSession(sessionId: number, adminId: number) {
    const token = await prisma.refreshToken.findUnique({ where: { id: sessionId } });
    if (!token) return null;
    await prisma.refreshToken.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
    await this.log({
      actorId: adminId,
      action: 'AUTH_SESSION_REVOKED',
      resourceType: 'RefreshToken',
      resourceId: sessionId,
      metadata: { targetUserId: token.userId },
    });
    return { id: sessionId, revoked: true };
  }
}
