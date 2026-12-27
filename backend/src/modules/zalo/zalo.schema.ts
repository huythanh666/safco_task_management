import { ZaloProviderMode } from '@prisma/client';
import { z } from 'zod';

export const updateZaloConfigSchema = z.object({
  body: z.object({
    botId: z.string().min(2).max(100).trim().optional(),
    botName: z.string().min(2).max(150).trim().optional(),
    botAccountName: z.string().min(2).max(100).trim().optional(),
    providerMode: z.nativeEnum(ZaloProviderMode),
    isActive: z.boolean().default(true),
    botToken: z.string().min(10).optional(),
    webhookSecret: z.string().min(8, 'Secret token Webhook tối thiểu 8 ký tự').max(256).optional(),
  }),
});

export const setWebhookSchema = z.object({
  body: z.object({
    url: z
      .string()
      .url('URL Webhook không hợp lệ')
      .refine((u) => u.startsWith('https://'), 'Zalo Bot yêu cầu Webhook URL phải dùng HTTPS công khai'),
    secretToken: z.string().min(8, 'Secret token tối thiểu 8 ký tự').max(256),
  }),
});

export const linkEmployeeZaloSchema = z.object({
  params: z.object({ userId: z.coerce.number().int().positive() }),
  body: z.object({
    zaloUserId: z.string().min(3, 'Zalo chat_id tối thiểu 3 ký tự').max(128).trim(),
    zaloDisplayName: z.string().max(150).optional().nullable(),
    isFollowingOa: z.boolean().optional().default(true),
  }),
});

export const testSendZaloSchema = z.object({
  body: z.object({
    userId: z.number().int().positive().optional(),
    chatId: z.string().min(3).max(128).optional(),
    message: z.string().min(1).max(1990).trim(),
  }).refine((v) => v.userId || v.chatId, {
    message: 'Vui lòng chọn nhân viên hoặc nhập trực tiếp Zalo chat_id.',
  }),
});
