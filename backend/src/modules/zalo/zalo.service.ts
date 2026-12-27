import {
  DeliveryStatus,
  NotificationChannel,
  Prisma,
  ZaloProviderMode,
} from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { getZaloPollerStatus } from '../../jobs/zalo.poller';
import { getZaloBotProvider, ZaloBotUpdateEvent } from '../../providers/zalo.provider';
import { decryptSecret, encryptSecret } from '../../utils/crypto';
import { formatVnDateTime } from '../../utils/date';
import { NotFoundError, UnauthorizedError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';

export class ZaloService {
  static async getActiveAccount() {
    let account = await prisma.zaloAccount.findFirst({
      where: { isActive: true },
      orderBy: { id: 'asc' },
    });

    if (!account) {
      account = await prisma.zaloAccount.create({
        data: {
          oaId: '2654916797201548653',
          oaName: 'Bot Safco Agent',
          appId: 'bot.wUeLkIyj',
          encryptedAccessToken: env.ZALO_BOT_TOKEN ? encryptSecret(env.ZALO_BOT_TOKEN) : null,
          encryptedWebhookSecret: env.ZALO_BOT_WEBHOOK_SECRET
            ? encryptSecret(env.ZALO_BOT_WEBHOOK_SECRET)
            : null,
          providerMode: env.ZALO_PROVIDER_MODE as ZaloProviderMode,
          isActive: true,
        },
      });
    } else if (!account.encryptedAccessToken && env.ZALO_BOT_TOKEN) {
      // Auto-hydrate encrypted bot token from env on first boot
      account = await prisma.zaloAccount.update({
        where: { id: account.id },
        data: {
          oaId: '2654916797201548653',
          oaName: 'Bot Safco Agent',
          appId: 'bot.wUeLkIyj',
          encryptedAccessToken: encryptSecret(env.ZALO_BOT_TOKEN),
          ...(env.ZALO_BOT_WEBHOOK_SECRET && !account.encryptedWebhookSecret
            ? { encryptedWebhookSecret: encryptSecret(env.ZALO_BOT_WEBHOOK_SECRET) }
            : {}),
          providerMode: env.ZALO_PROVIDER_MODE as ZaloProviderMode,
        },
      });
    }

    return account;
  }

  private static resolveBotToken(account: { encryptedAccessToken: string | null }): string | undefined {
    if (account.encryptedAccessToken) {
      return decryptSecret(account.encryptedAccessToken);
    }
    return env.ZALO_BOT_TOKEN || undefined;
  }

  static async getConfigSafe() {
    const acc = await this.getActiveAccount();
    const [linkedCount, webhookSetting] = await Promise.all([
      prisma.employeeZaloAccount.count({ where: { zaloAccountId: acc.id } }),
      prisma.systemSetting.findUnique({ where: { settingKey: 'zalo_webhook_url' } }),
    ]);
    const webhookUrl =
      webhookSetting?.settingValue && typeof webhookSetting.settingValue === 'object'
        ? ((webhookSetting.settingValue as { url?: string }).url ?? null)
        : null;
    return {
      id: acc.id,
      botId: acc.oaId,
      botName: acc.oaName,
      botAccountName: acc.appId,
      inviteUrl: env.ZALO_BOT_INVITE_URL || `https://bot.zaloplatforms.com/groups/invite/${acc.appId}`,
      providerMode: acc.providerMode,
      isActive: acc.isActive,
      hasBotToken: !!acc.encryptedAccessToken || !!env.ZALO_BOT_TOKEN,
      hasWebhookSecret: !!acc.encryptedWebhookSecret,
      webhookUrl,
      pollerStatus: getZaloPollerStatus(),
      lastSyncedAt: acc.lastSyncedAt,
      linkedEmployeeCount: linkedCount,
    };
  }

  static async updateConfig(
    input: {
      botId?: string;
      botName?: string;
      botAccountName?: string;
      providerMode: ZaloProviderMode;
      isActive: boolean;
      botToken?: string;
      webhookSecret?: string;
    },
    actorId: number,
    requestId?: string
  ) {
    const existing = await this.getActiveAccount();

    await prisma.zaloAccount.update({
      where: { id: existing.id },
      data: {
        ...(input.botId ? { oaId: input.botId } : {}),
        ...(input.botName ? { oaName: input.botName } : {}),
        ...(input.botAccountName ? { appId: input.botAccountName } : {}),
        providerMode: input.providerMode,
        isActive: input.isActive,
        ...(input.botToken ? { encryptedAccessToken: encryptSecret(input.botToken) } : {}),
        ...(input.webhookSecret ? { encryptedWebhookSecret: encryptSecret(input.webhookSecret) } : {}),
        lastSyncedAt: new Date(),
      },
    });

    await AuditService.log({
      actorId,
      action: 'ZALO_BOT_CONFIG_UPDATED',
      resourceType: 'ZaloAccount',
      resourceId: existing.id,
      requestId,
      metadata: { providerMode: input.providerMode, isActive: input.isActive },
    });

    return this.getConfigSafe();
  }

  static async verifyBotConnection(actorId: number) {
    const acc = await this.getActiveAccount();
    const provider = getZaloBotProvider(acc.providerMode);
    const botToken = this.resolveBotToken(acc);

    const info = await provider.getMe(botToken);
    await prisma.zaloAccount.update({
      where: { id: acc.id },
      data: {
        oaId: info.id,
        oaName: info.displayName,
        appId: info.accountName,
        lastSyncedAt: new Date(),
      },
    });

    await AuditService.log({
      actorId,
      action: 'ZALO_BOT_VERIFIED',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
      metadata: { botId: info.id, displayName: info.displayName, accountName: info.accountName },
    });

    return {
      bot: info,
      config: await this.getConfigSafe(),
    };
  }

  static async registerWebhook(url: string, secretToken: string, actorId: number, requestId?: string) {
    const acc = await this.getActiveAccount();
    const provider = getZaloBotProvider(acc.providerMode);
    const botToken = this.resolveBotToken(acc);

    const res = await provider.setWebhook({ botToken, url, secretToken });
    await prisma.$transaction([
      prisma.zaloAccount.update({
        where: { id: acc.id },
        data: {
          encryptedWebhookSecret: encryptSecret(secretToken),
          lastSyncedAt: new Date(),
        },
      }),
      prisma.systemSetting.upsert({
        where: { settingKey: 'zalo_webhook_url' },
        update: { settingValue: { url }, updatedBy: actorId },
        create: {
          settingKey: 'zalo_webhook_url',
          category: 'ZALO_BOT',
          description: 'Webhook HTTPS URL cho Zalo Bot',
          settingValue: { url },
          updatedBy: actorId,
        },
      }),
    ]);

    await AuditService.log({
      actorId,
      action: 'ZALO_BOT_WEBHOOK_SET',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
      requestId,
      metadata: { url },
    });

    return res;
  }

  static async removeWebhook(actorId: number) {
    const acc = await this.getActiveAccount();
    const provider = getZaloBotProvider(acc.providerMode);
    const botToken = this.resolveBotToken(acc);
    const res = await provider.deleteWebhook(botToken);
    await prisma.systemSetting.deleteMany({ where: { settingKey: 'zalo_webhook_url' } });
    await AuditService.log({
      actorId,
      action: 'ZALO_BOT_WEBHOOK_DELETED',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
    });
    return res;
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

    return users.map((u) => {
      const link = u.employeeZaloAccount;
      return {
        userId: u.id,
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        zaloLink: link
          ? {
              id: link.id,
              zaloUserId: link.zaloUserId, // Zalo Bot chat_id
              zaloDisplayName: link.zaloDisplayName,
              isFollowingOa: link.isFollowingOa, // Active bot subscription
              lastUserInteractionAt: link.lastUserInteractionAt,
              linkedAt: link.linkedAt,
            }
          : null,
      };
    });
  }

  static async linkEmployee(
    userId: number,
    input: { zaloUserId: string; zaloDisplayName?: string | null; isFollowingOa: boolean },
    actorId: number | null,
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
      action: 'ZALO_BOT_EMPLOYEE_LINKED',
      resourceType: 'EmployeeZaloAccount',
      resourceId: saved.id,
      requestId,
      metadata: { userId, chatId: input.zaloUserId },
    });

    return saved;
  }

  static async unlinkEmployee(userId: number, actorId: number, requestId?: string) {
    await prisma.employeeZaloAccount.deleteMany({ where: { userId } });
    await AuditService.log({
      actorId,
      action: 'ZALO_BOT_EMPLOYEE_UNLINKED',
      resourceType: 'User',
      resourceId: userId,
      requestId,
    });
  }

  /**
   * Non-blocking Zalo Bot notification dispatcher.
   * Sends directly via Zalo Bot Platform sendMessage API without requiring Zalo OA or ZBS templates.
   */
  static async dispatchForUser(params: {
    userId: number;
    text: string;
    reminderId?: number | null;
    notificationId?: number | null;
  }) {
    try {
      const acc = await this.getActiveAccount();
      if (!acc.isActive) return null;

      const provider = getZaloBotProvider(acc.providerMode);
      const link = await prisma.employeeZaloAccount.findUnique({ where: { userId: params.userId } });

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
            errorMessage: 'Nhân viên chưa liên kết Zalo Bot chat_id (nhắn /link <Mã NV> cho Bot).',
            attemptCount: 0,
          },
        });
      }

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
            errorCode: 'BOT_NOTIFICATIONS_MUTED',
            errorMessage: 'Nhân viên đang tắt nhận thông báo từ Zalo Bot.',
            attemptCount: 0,
          },
        });
      }

      const botToken = this.resolveBotToken(acc);
      const delivery = await provider.sendMessage({
        chatId: link.zaloUserId,
        text: params.text,
        botToken,
      });

      return prisma.notificationLog.create({
        data: {
          reminderId: params.reminderId ?? null,
          notificationId: params.notificationId ?? null,
          channel: NotificationChannel.ZALO_OA,
          recipientUserId: params.userId,
          recipientZaloUid: link.zaloUserId,
          providerName: delivery.providerName,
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

  static async sendDirectToChatId(chatId: string, text: string, actorId: number) {
    const acc = await this.getActiveAccount();
    const provider = getZaloBotProvider(acc.providerMode);
    const botToken = this.resolveBotToken(acc);
    const delivery = await provider.sendMessage({ chatId, text, botToken });

    return prisma.notificationLog.create({
      data: {
        channel: NotificationChannel.ZALO_OA,
        recipientUserId: actorId,
        recipientZaloUid: chatId,
        providerName: delivery.providerName,
        payloadJson: { text },
        status: delivery.success ? DeliveryStatus.SENT : DeliveryStatus.FAILED,
        externalMessageId: delivery.externalMessageId ?? null,
        errorCode: delivery.errorCode ?? null,
        errorMessage: delivery.errorMessage ?? null,
        attemptCount: 1,
        sentAt: delivery.success ? new Date() : null,
      },
    });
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
      'Bạn vừa nhận được một công việc mới.',
      `Mã việc: ${params.taskCode}`,
      `Nội dung: ${params.title}`,
      `Người giao: ${params.assignerName}`,
      `Độ ưu tiên: ${params.priority}`,
      `Hạn hoàn thành: ${formatVnDateTime(params.deadline)}`,
      '',
      'Vui lòng đăng nhập hệ thống SAFCO Giao Việc để xác nhận tiếp nhận và xem chi tiết.',
    ].join('\n');
  }

  /**
   * Processes incoming Zalo Bot event (from Webhook OR getUpdates polling).
   * Supports self-linking via `/link <employeeCode|email>` or `/id`.
   */
  static async processBotEvent(event: ZaloBotUpdateEvent) {
    const acc = await this.getActiveAccount();
    const provider = getZaloBotProvider(acc.providerMode);
    const botToken = this.resolveBotToken(acc);

    const chatId = event.message?.chat?.id || event.message?.from?.id;
    const displayName = event.message?.from?.display_name || undefined;
    const text = (event.message?.text || '').trim();
    const eventName = event.event_name || 'unknown';

    let actionTaken = 'logged';

    if (chatId) {
      // Update last interaction timestamp for any already linked user
      await prisma.employeeZaloAccount.updateMany({
        where: { zaloAccountId: acc.id, zaloUserId: chatId },
        data: { lastUserInteractionAt: new Date(), isFollowingOa: true },
      });

      // Handle self-linking command: /link SAF-0005 or /link nhanvien1@safco.vn
      const linkMatch = text.match(/^\/(?:link|start)\s+(\S+)/i);
      if (linkMatch) {
        const identifier = linkMatch[1].trim();
        const user = await prisma.user.findFirst({
          where: {
            deletedAt: null,
            OR: [{ employeeCode: identifier.toUpperCase() }, { email: identifier.toLowerCase() }],
          },
        });

        if (user) {
          await this.linkEmployee(
            user.id,
            { zaloUserId: chatId, zaloDisplayName: displayName ?? user.fullName, isFollowingOa: true },
            null
          );
          actionTaken = `linked_user_${user.employeeCode}`;
          await provider.sendMessage({
            chatId,
            botToken,
            text: `✅ Liên kết thành công!\nNhân viên: ${user.fullName} (${user.employeeCode})\nChat ID: ${chatId}\n\nBạn sẽ nhận thông báo giao việc & nhắc hạn tự động từ hệ thống SAFCO Giao Việc tại đây.`,
          });
        } else {
          actionTaken = 'link_user_not_found';
          await provider.sendMessage({
            chatId,
            botToken,
            text: `❌ Không tìm thấy nhân viên với mã/email "${identifier}".\nVui lòng kiểm tra lại và nhắn: /link <Mã NV hoặc Email công ty>`,
          });
        }
      } else if (/^\/id$/i.test(text) || /^\/start$/i.test(text)) {
        actionTaken = 'replied_chat_id';
        await provider.sendMessage({
          chatId,
          botToken,
          text: `🤖 Bot Safco Agent\nChat ID của bạn: ${chatId}\n\nĐể tự động liên kết nhận thông báo công việc, hãy nhắn:\n/link <Mã nhân viên hoặc Email công ty>\nVí dụ: /link SAF-0002`,
        });
      } else if (text.length > 0) {
        const existingLink = await prisma.employeeZaloAccount.findFirst({
          where: { zaloAccountId: acc.id, zaloUserId: chatId },
          include: { user: { select: { employeeCode: true, fullName: true } } },
        });
        if (!existingLink) {
          actionTaken = 'sent_link_guide';
          await provider.sendMessage({
            chatId,
            botToken,
            text: `🤖 Xin chào${displayName ? ` ${displayName}` : ''}!\nChat ID của bạn là: ${chatId}\n\nĐể liên kết nhận thông báo giao việc tự động, vui lòng nhắn:\n/link <Mã nhân viên hoặc Email>\nVí dụ: /link SAF-0002`,
          });
        }
      }
    }

    await AuditService.log({
      action: 'ZALO_BOT_EVENT_PROCESSED',
      resourceType: 'ZaloAccount',
      resourceId: acc.id,
      metadata: { eventName, chatId: chatId ?? null, actionTaken },
    });

    return { received: true, eventName, chatId: chatId ?? null, displayName: displayName ?? null, text, actionTaken };
  }

  static async handleWebhook(payload: ZaloBotUpdateEvent, secretTokenHeader?: string) {
    const acc = await this.getActiveAccount();

    if (acc.encryptedWebhookSecret) {
      const expectedSecret = decryptSecret(acc.encryptedWebhookSecret);
      const provided = (secretTokenHeader || '').trim();
      if (!provided || provided !== expectedSecret) {
        throw new UnauthorizedError(
          'Header X-Bot-Api-Secret-Token không hợp lệ.',
          'INVALID_WEBHOOK_SIGNATURE'
        );
      }
    }

    return this.processBotEvent(payload);
  }

  static async pollLatestUpdate() {
    const acc = await this.getActiveAccount();
    const provider = getZaloBotProvider(acc.providerMode);
    const botToken = this.resolveBotToken(acc);

    const events = await provider.getUpdates(botToken, 8);
    if (events.length === 0) {
      return {
        hasUpdate: false,
        message:
          'Chưa có tin nhắn mới gửi tới Bot. Hiện hệ thống đã bật lắng nghe tự động — hãy nhắn lại /link SAF-0002 vào Zalo Bot ngay bây giờ, Bot sẽ tự liên kết & phản hồi trong 1 giây!',
      };
    }

    const last = await this.processBotEvent(events[events.length - 1]);
    return { hasUpdate: true, ...last };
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
