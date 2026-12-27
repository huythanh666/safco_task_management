import {
  DeliveryStatus,
  NotificationChannel,
  Prisma,
  ZaloProviderMode,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { getZaloProvider } from '../../providers/zalo.provider';
import { computeZaloWebhookMac, decryptSecret, encryptSecret } from '../../utils/crypto';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { formatVnDateTime } from '../../utils/date';
import { AuditService } from '../audit/audit.service';

const INTERACTION_WINDOW_MS = 48 * 60 * 60 * 1000; // Official Zalo OA 48h interaction window

export class ZaloService {
  static async getActiveAccount() {
    let account = await prisma.zaloAccount.findFirst({
      where: { isActive: true },
      orderBy: { id: 'asc' },
    });
    if (!account) {
      account = await prisma.zaloAccount.create({
        data: {
          oaId: process.env.ZALO_OA_ID || 'SAFCO_OA_MOCK',
          oaName: 'SAFCO Official Account',
          appId: process.env.ZALO_APP_ID || 'MOCK_APP_ID',
          providerMode: ZaloProviderMode.MOCK,
          isActive: true,
        },
      });
    }
    return account;
  }

  static async getConfigSafe() {
    const acc = await this.getActiveAccount();
    const linkedCount = await prisma.employeeZaloAccount.count({ where: { zaloAccountId: acc.id } });
    return {
      id: acc.id,
      oaId: acc.oaId,
      oaName: acc.oaName,
      appId: acc.appId,
      providerMode: acc.providerMode,
      isActive: acc.isActive,
      hasAccessToken: !!acc.encryptedAccessToken,
      hasRefreshToken: !!acc.encryptedRefreshToken,
      hasWebhookSecret: !!acc.encryptedWebhookSecret,
      tokenExpiresAt: acc.tokenExpiresAt,
      lastSyncedAt: acc.lastSyncedAt,
      linkedEmployeeCount: linkedCount,
    };
  }

  static async updateConfig(
    input: {
      oaId: string;
      oaName: string;
      appId: string;
      providerMode: ZaloProviderMode;
      isActive: boolean;
      accessToken?: string;
      refreshToken?: string;
      webhookSecret?: string;
    },
    actorId: number,
    requestId?: string
  ) {
    const existing = await this.getActiveAccount();

    await prisma.zaloAccount.update({
      where: { id: existing.id },
      data: {
        oaId: input.oaId,
        oaName: input.oaName,
        appId: input.appId,
        providerMode: input.providerMode,
        isActive: input.isActive,
        ...(input.accessToken ? { encryptedAccessToken: encryptSecret(input.accessToken) } : {}),
        ...(input.refreshToken ? { encryptedRefreshToken: encryptSecret(input.refreshToken) } : {}),
        ...(input.webhookSecret ? { encryptedWebhookSecret: encryptSecret(input.webhookSecret) } : {}),
        lastSyncedAt: new Date(),
      },
    });

    await AuditService.log({
      actorId,
      action: 'ZALO_CONFIG_UPDATED',
      resourceType: 'ZaloAccount',
      resourceId: existing.id,
      requestId,
      metadata: { oaId: input.oaId, providerMode: input.providerMode },
    });

    return this.getConfigSafe();
  }

  static async getOAuthUrl() {
    const acc = await this.getActiveAccount();
    const redirectUri = encodeURIComponent(
      process.env.ZALO_REDIRECT_URI || 'http://localhost:4000/api/v1/zalo/oauth/callback'
    );
    const url = `https://oauth.zaloapp.com/v4/oa/permission?app_id=${encodeURIComponent(acc.appId)}&redirect_uri=${redirectUri}`;
    return {
      url,
      providerMode: acc.providerMode,
      note:
        acc.providerMode === ZaloProviderMode.MOCK
          ? 'Hệ thống đang ở chế độ MOCK. Khi chuyển sang LIVE với ZALO_APP_ID & ZALO_APP_SECRET thật, đường dẫn này mở màn hình cấp quyền OA chính thức.'
          : 'Mở đường dẫn này trên trình duyệt Quản trị viên OA để cấp quyền kết nối.',
    };
  }

  static async handleOAuthCallback(code: string, actorId?: number) {
    if (!code) throw new BadRequestError('Thiếu authorization code từ Zalo OAuth.');
    const acc = await this.getActiveAccount();
    const provider = getZaloProvider(acc.providerMode);
    const appSecret = process.env.ZALO_APP_SECRET || '';

    const tokens = await provider.exchangeOAuthCode({
      appId: acc.appId,
      appSecret,
      code,
    });

    const expiresAt = new Date(Date.now() + tokens.expiresInSeconds * 1000);
    await prisma.zaloAccount.update({
      where: { id: acc.id },
      data: {
        encryptedAccessToken: encryptSecret(tokens.accessToken),
        encryptedRefreshToken: encryptSecret(tokens.refreshToken),
        tokenExpiresAt: expiresAt,
        lastSyncedAt: new Date(),
      },
    });

    await AuditService.log({
      actorId: actorId ?? null,
      action: 'ZALO_OAUTH_CONNECTED',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
      metadata: { providerMode: acc.providerMode },
    });

    return this.getConfigSafe();
  }

  static async refreshToken(actorId?: number) {
    const acc = await this.getActiveAccount();
    const provider = getZaloProvider(acc.providerMode);

    if (acc.providerMode === ZaloProviderMode.LIVE && !acc.encryptedRefreshToken) {
      throw new BadRequestError('Chưa có refresh token để làm mới. Vui lòng kết nối lại OAuth.');
    }

    const refreshToken = acc.encryptedRefreshToken ? decryptSecret(acc.encryptedRefreshToken) : 'mock_refresh';
    const tokens = await provider.refreshAccessToken({
      appId: acc.appId,
      appSecret: process.env.ZALO_APP_SECRET || '',
      refreshToken,
    });

    const expiresAt = new Date(Date.now() + tokens.expiresInSeconds * 1000);
    await prisma.zaloAccount.update({
      where: { id: acc.id },
      data: {
        encryptedAccessToken: encryptSecret(tokens.accessToken),
        encryptedRefreshToken: encryptSecret(tokens.refreshToken),
        tokenExpiresAt: expiresAt,
        lastSyncedAt: new Date(),
      },
    });

    await AuditService.log({
      actorId: actorId ?? null,
      action: 'ZALO_TOKEN_REFRESHED',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
    });

    return this.getConfigSafe();
  }

  static async listEmployeesWithZalo() {
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { employeeCode: 'asc' },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        email: true,
        phone: true,
        employeeZaloAccount: true,
      },
    });

    const now = Date.now();
    return users.map((u) => {
      const link = u.employeeZaloAccount;
      const within48h = link?.lastUserInteractionAt
        ? now - link.lastUserInteractionAt.getTime() <= INTERACTION_WINDOW_MS
        : false;
      return {
        userId: u.id,
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        zaloLink: link
          ? {
              id: link.id,
              zaloUserId: link.zaloUserId,
              zaloDisplayName: link.zaloDisplayName,
              isFollowingOa: link.isFollowingOa,
              lastUserInteractionAt: link.lastUserInteractionAt,
              within48hWindow: within48h,
              linkedAt: link.linkedAt,
            }
          : null,
      };
    });
  }

  static async linkEmployee(
    userId: number,
    input: { zaloUserId: string; zaloDisplayName?: string | null; isFollowingOa: boolean },
    actorId: number,
    requestId?: string
  ) {
    const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (!user) throw new NotFoundError('Không tìm thấy nhân viên.');

    const acc = await this.getActiveAccount();
    const saved = await prisma.employeeZaloAccount.upsert({
      where: { userId },
      update: {
        zaloAccountId: acc.id,
        zaloUserId: input.zaloUserId,
        zaloDisplayName: input.zaloDisplayName ?? user.fullName,
        isFollowingOa: input.isFollowingOa,
        lastUserInteractionAt: new Date(),
        verifiedAt: new Date(),
      },
      create: {
        userId,
        zaloAccountId: acc.id,
        zaloUserId: input.zaloUserId,
        zaloDisplayName: input.zaloDisplayName ?? user.fullName,
        isFollowingOa: input.isFollowingOa,
        lastUserInteractionAt: new Date(),
        verifiedAt: new Date(),
      },
    });

    await AuditService.log({
      actorId,
      action: 'ZALO_EMPLOYEE_LINKED',
      resourceType: 'EmployeeZaloAccount',
      resourceId: saved.id,
      requestId,
      metadata: { userId, zaloUserId: input.zaloUserId },
    });

    return saved;
  }

  static async unlinkEmployee(userId: number, actorId: number, requestId?: string) {
    await prisma.employeeZaloAccount.deleteMany({ where: { userId } });
    await AuditService.log({
      actorId,
      action: 'ZALO_EMPLOYEE_UNLINKED',
      resourceType: 'User',
      resourceId: userId,
      requestId,
    });
  }

  /**
   * Safe, non-blocking Zalo notification dispatcher.
   * NEVER throws to callers so Zalo API issues cannot block core task workflows.
   */
  static async dispatchForUser(params: {
    userId: number;
    text: string;
    reminderId?: number | null;
    notificationId?: number | null;
    templateId?: string | null;
    templateData?: Record<string, string>;
  }) {
    try {
      const acc = await this.getActiveAccount();
      if (!acc.isActive) return null;

      const provider = getZaloProvider(acc.providerMode);
      const link = await prisma.employeeZaloAccount.findUnique({ where: { userId: params.userId } });

      // Policy check 1: Employee must be linked to Zalo UID
      if (!link) {
        return prisma.notificationLog.create({
          data: {
            reminderId: params.reminderId ?? null,
            notificationId: params.notificationId ?? null,
            channel: NotificationChannel.ZALO_OA,
            recipientUserId: params.userId,
            providerName: provider.providerName,
            payloadJson: { text: params.text },
            status: DeliveryStatus.SKIPPED,
            errorCode: 'EMPLOYEE_NOT_LINKED_ZALO',
            errorMessage: 'Nhân viên chưa liên kết Zalo UID.',
            attemptCount: 0,
          },
        });
      }

      // Policy check 2: Recipient must be following OA
      if (!link.isFollowingOa) {
        return prisma.notificationLog.create({
          data: {
            reminderId: params.reminderId ?? null,
            notificationId: params.notificationId ?? null,
            channel: NotificationChannel.ZALO_OA,
            recipientUserId: params.userId,
            recipientZaloUid: link.zaloUserId,
            providerName: provider.providerName,
            payloadJson: { text: params.text },
            status: DeliveryStatus.SKIPPED,
            errorCode: 'USER_UNFOLLOWED_OA',
            errorMessage: 'Nhân viên đã bỏ quan tâm Zalo OA.',
            attemptCount: 0,
          },
        });
      }

      // Policy check 3: 48h interaction window vs approved ZBS Template
      const within48h = link.lastUserInteractionAt
        ? Date.now() - link.lastUserInteractionAt.getTime() <= INTERACTION_WINDOW_MS
        : false;

      let accessToken: string | undefined;
      if (acc.providerMode === ZaloProviderMode.LIVE) {
        // Auto-refresh token if expiring within 5 minutes
        if (
          acc.tokenExpiresAt &&
          acc.tokenExpiresAt.getTime() - Date.now() < 5 * 60 * 1000 &&
          acc.encryptedRefreshToken
        ) {
          await this.refreshToken().catch(() => {});
          const refreshed = await prisma.zaloAccount.findUnique({ where: { id: acc.id } });
          if (refreshed?.encryptedAccessToken) {
            accessToken = decryptSecret(refreshed.encryptedAccessToken);
          }
        } else if (acc.encryptedAccessToken) {
          accessToken = decryptSecret(acc.encryptedAccessToken);
        }
      }

      // If outside 48h window in LIVE mode and no ZBS template provided -> skip per official Zalo policy
      if (!within48h && !params.templateId && acc.providerMode === ZaloProviderMode.LIVE) {
        return prisma.notificationLog.create({
          data: {
            reminderId: params.reminderId ?? null,
            notificationId: params.notificationId ?? null,
            channel: NotificationChannel.ZALO_OA,
            recipientUserId: params.userId,
            recipientZaloUid: link.zaloUserId,
            providerName: provider.providerName,
            payloadJson: { text: params.text },
            status: DeliveryStatus.SKIPPED,
            errorCode: 'OUTSIDE_48H_NO_ZBS_TEMPLATE',
            errorMessage: 'Quá cửa sổ tương tác 48 giờ và chưa cấu hình mã ZBS Template được duyệt.',
            attemptCount: 0,
          },
        });
      }

      const useZbs = Boolean(params.templateId && !within48h);
      const delivery = useZbs
        ? await provider.sendZbsTemplate({
            zaloUserId: link.zaloUserId,
            templateId: params.templateId!,
            templateData: params.templateData ?? { message: params.text },
            accessToken,
          })
        : await provider.sendTextMessage({
            zaloUserId: link.zaloUserId,
            text: params.text,
            accessToken,
          });

      return prisma.notificationLog.create({
        data: {
          reminderId: params.reminderId ?? null,
          notificationId: params.notificationId ?? null,
          channel: useZbs ? NotificationChannel.ZALO_ZBS : NotificationChannel.ZALO_OA,
          recipientUserId: params.userId,
          recipientZaloUid: link.zaloUserId,
          providerName: delivery.providerName,
          templateId: useZbs ? params.templateId ?? null : null,
          payloadJson: { text: params.text },
          status: delivery.success ? DeliveryStatus.SENT : DeliveryStatus.FAILED,
          externalMessageId: delivery.externalMessageId ?? null,
          errorCode: delivery.errorCode ?? null,
          errorMessage: delivery.errorMessage ?? null,
          attemptCount: 1,
          sentAt: delivery.success ? new Date() : null,
        },
      });
    } catch (err) {
      console.error('[ZaloService] Non-blocking dispatch error:', err);
      return null;
    }
  }

  static formatTaskAssignedMessage(params: {
    taskCode: string;
    title: string;
    assignerName: string;
    priority: string;
    deadline: Date;
    isSubtask?: boolean;
  }): string {
    const header = params.isSubtask ? 'SAFCO - THÔNG BÁO CÔNG VIỆC CON' : 'SAFCO - THÔNG BÁO GIAO VIỆC';
    return [
      header,
      '',
      `Bạn vừa nhận được một công việc mới.`,
      `Mã việc: ${params.taskCode}`,
      `Nội dung: ${params.title}`,
      `Người giao: ${params.assignerName}`,
      `Độ ưu tiên: ${params.priority}`,
      `Hạn hoàn thành: ${formatVnDateTime(params.deadline)}`,
      '',
      'Vui lòng đăng nhập hệ thống SAFCO Giao Việc để xác nhận tiếp nhận và xem chi tiết.',
    ].join('\n');
  }

  static async handleWebhook(
    payload: {
      app_id?: string;
      event_name?: string;
      timestamp?: string;
      sender?: { id?: string };
      follower?: { id?: string };
    },
    rawBody: string,
    signatureHeader?: string
  ) {
    const acc = await this.getActiveAccount();

    // Verify webhook signature when webhookSecret is configured
    if (acc.encryptedWebhookSecret) {
      const secret = decryptSecret(acc.encryptedWebhookSecret);
      const expected = computeZaloWebhookMac(
        payload.app_id || acc.appId,
        rawBody,
        String(payload.timestamp || ''),
        secret
      );
      const provided = (signatureHeader || '').replace(/^mac=/i, '').trim();
      if (!provided || provided !== expected) {
        throw new UnauthorizedError('Chữ ký Zalo Webhook không hợp lệ.', 'INVALID_WEBHOOK_SIGNATURE');
      }
    }

    const zaloUid = payload.follower?.id || payload.sender?.id;
    const eventName = payload.event_name || 'unknown';

    if (zaloUid) {
      if (eventName === 'follow') {
        await prisma.employeeZaloAccount.updateMany({
          where: { zaloAccountId: acc.id, zaloUserId: zaloUid },
          data: { isFollowingOa: true, lastUserInteractionAt: new Date() },
        });
      } else if (eventName === 'unfollow') {
        await prisma.employeeZaloAccount.updateMany({
          where: { zaloAccountId: acc.id, zaloUserId: zaloUid },
          data: { isFollowingOa: false },
        });
      } else if (eventName.startsWith('user_send_')) {
        await prisma.employeeZaloAccount.updateMany({
          where: { zaloAccountId: acc.id, zaloUserId: zaloUid },
          data: { isFollowingOa: true, lastUserInteractionAt: new Date() },
        });
      }
    }

    await AuditService.log({
      action: 'ZALO_WEBHOOK_RECEIVED',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
      metadata: { eventName, zaloUid: zaloUid ?? null },
    });

    return { received: true, eventName, zaloUid: zaloUid ?? null };
  }

  static async listLogs(params: {
    page: number;
    limit: number;
    channel?: NotificationChannel;
    status?: DeliveryStatus;
  }) {
    const where: Prisma.NotificationLogWhereInput = {};
    if (params.channel) where.channel = params.channel;
    if (params.status) where.status = params.status;

    const [items, total] = await Promise.all([
      prisma.notificationLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          recipientUser: { select: { id: true, employeeCode: true, fullName: true } },
        },
      }),
      prisma.notificationLog.count({ where }),
    ]);

    return { items, total };
  }
}
