import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

export type FileReviewStatus = 'PENDING_LEAD_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface FileReviewMetadata {
  fileId: number;
  taskId: number;
  status: FileReviewStatus;
  reviewedBy?: number | null;
  reviewerName?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
}

const CATEGORY = 'FILE_REVIEWS';

function keyForFile(fileId: number): string {
  return `file_review_${fileId}`;
}

export class FileReviewService {
  static async setReview(meta: FileReviewMetadata, actorId?: number): Promise<FileReviewMetadata> {
    await prisma.systemSetting.upsert({
      where: { settingKey: keyForFile(meta.fileId) },
      update: {
        settingValue: meta as unknown as Prisma.InputJsonValue,
        category: CATEGORY,
        description: `Trạng thái Trưởng nhóm duyệt tệp #${meta.fileId} (Task #${meta.taskId})`,
        ...(actorId ? { updatedBy: actorId } : {}),
      },
      create: {
        settingKey: keyForFile(meta.fileId),
        settingValue: meta as unknown as Prisma.InputJsonValue,
        category: CATEGORY,
        description: `Trạng thái Trưởng nhóm duyệt tệp #${meta.fileId} (Task #${meta.taskId})`,
        ...(actorId ? { updatedBy: actorId } : {}),
      },
    });
    return meta;
  }

  static async getReview(fileId: number): Promise<FileReviewMetadata | null> {
    const row = await prisma.systemSetting.findUnique({
      where: { settingKey: keyForFile(fileId) },
    });
    if (!row) return null;
    return row.settingValue as unknown as FileReviewMetadata;
  }

  static async getReviewMapForFileIds(fileIds: number[]): Promise<Map<number, FileReviewMetadata>> {
    const map = new Map<number, FileReviewMetadata>();
    if (fileIds.length === 0) return map;

    const rows = await prisma.systemSetting.findMany({
      where: { settingKey: { in: fileIds.map(keyForFile) } },
    });

    for (const r of rows) {
      const val = r.settingValue as unknown as FileReviewMetadata;
      if (val && typeof val.fileId === 'number') {
        map.set(val.fileId, val);
      }
    }
    return map;
  }
}
