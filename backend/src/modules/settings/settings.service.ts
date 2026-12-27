import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuditService } from '../audit/audit.service';

export class SettingsService {
  static list(category?: string) {
    return prisma.systemSetting.findMany({
      where: category ? { category } : undefined,
      orderBy: { settingKey: 'asc' },
    });
  }

  static async upsert(
    settingKey: string,
    settingValue: Prisma.InputJsonValue,
    category: string,
    description: string | undefined,
    actorId: number,
    requestId?: string
  ) {
    const saved = await prisma.systemSetting.upsert({
      where: { settingKey },
      update: { settingValue, category, ...(description ? { description } : {}), updatedBy: actorId },
      create: { settingKey, settingValue, category, description, updatedBy: actorId },
    });

    await AuditService.log({
      actorId,
      action: 'SYSTEM_SETTING_UPDATED',
      resourceType: 'SystemSetting',
      resourceId: settingKey,
      requestId,
      metadata: { category },
    });

    return saved;
  }
}
