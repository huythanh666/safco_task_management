import { z } from 'zod';
import { ZaloProviderMode } from '@prisma/client';

export const updateZaloConfigSchema = z.object({
  body: z.object({
    oaId: z.string().min(2).max(100).trim(),
    oaName: z.string().min(2).max(150).trim(),
    appId: z.string().min(2).max(100).trim(),
    providerMode: z.nativeEnum(ZaloProviderMode),
    isActive: z.boolean().default(true),
    accessToken: z.string().optional(),
    refreshToken: z.string().optional(),
    webhookSecret: z.string().optional(),
  }),
});

export const linkEmployeeZaloSchema = z.object({
  params: z.object({ userId: z.coerce.number().int().positive() }),
  body: z.object({
    zaloUserId: z.string().min(3, 'Zalo UID tối thiểu 3 ký tự').max(128).trim(),
    zaloDisplayName: z.string().max(150).optional().nullable(),
    isFollowingOa: z.boolean().optional().default(true),
  }),
});

export const testSendZaloSchema = z.object({
  body: z.object({
    userId: z.number().int().positive(),
    message: z.string().min(3).max(1000).trim(),
    templateId: z.string().max(100).optional(),
  }),
});
