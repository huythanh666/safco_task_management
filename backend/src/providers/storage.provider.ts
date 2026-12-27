import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { StorageProviderType } from '@prisma/client';
import { env } from '../config/env';

export interface StorageSaveContext {
  originalFileName?: string;
  departmentCode?: string | null;
  taskCode?: string;
  taskTitle?: string;
  fileCategory?: string;
  isRecurringWeekly?: boolean;
}

export interface StoredFileResult {
  provider: StorageProviderType;
  storedName: string;
  storagePath: string;
  sha256Hash: string;
}

export interface IStorageProvider {
  readonly providerType: StorageProviderType;
  readonly rootDirectory: string;
  save(buffer: Buffer, extension: string, context?: StorageSaveContext): Promise<StoredFileResult>;
  getReadStream(storagePath: string): Promise<Readable>;
  archiveToTrash(storagePath: string): Promise<string | null>;
  delete(storagePath: string): Promise<void>;
}

const DEPARTMENT_FOLDER_MAP: Record<string, string> = {
  BGD: 'BAN_GIAM_DOC',
  KT_TH: 'PHONG_KE_TOAN_TONG_HOP',
  KINH_DOANH: 'PHONG_KINH_DOANH',
  XUONG_SO_CHE: 'XUONG_SO_CHE',
};

const CATEGORY_FOLDER_MAP: Record<string, string> = {
  ASSIGNMENT: '01_Tai_Lieu_Giao_Viec',
  INSTRUCTION: '02_Huong_Dan_Thuc_Hien',
  PROGRESS: '03_Bao_Cao_Tien_Do',
  RESULT: '04_Bao_Cao_Ket_Qua',
  REVIEW: '05_Phan_Hoi_Nghiem_Thu',
};

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function slugifySegment(input: string, maxLen = 48): string {
  const ascii = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (ascii || 'file').slice(0, maxLen);
}

function getVnTimeParts(now = new Date()) {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const yyyy = String(vn.getUTCFullYear());
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const min = String(vn.getUTCMinutes()).padStart(2, '0');
  return { yyyy, mm, dd, hh, min };
}

export class LocalStorageProvider implements IStorageProvider {
  public readonly providerType = StorageProviderType.LOCAL;
  public readonly rootDirectory: string;

  constructor(rootDir?: string) {
    const raw = (rootDir ?? env.LOCAL_STORAGE_DIR).trim();
    this.rootDirectory = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(process.cwd(), raw);
    fs.mkdirSync(this.rootDirectory, { recursive: true });
  }

  private assertSafePath(relativePath: string): string {
    const resolved = path.resolve(this.rootDirectory, relativePath);
    const normalizedRoot = path.resolve(this.rootDirectory);
    const rootWithSep = normalizedRoot.endsWith(path.sep) ? normalizedRoot : normalizedRoot + path.sep;
    if (resolved !== normalizedRoot && !resolved.startsWith(rootWithSep)) {
      throw new Error('Invalid storage path traversal attempt');
    }
    return resolved;
  }

  async save(buffer: Buffer, extension: string, context?: StorageSaveContext): Promise<StoredFileResult> {
    const { yyyy, mm, dd, hh, min } = getVnTimeParts();
    const shortId = crypto.randomUUID().slice(0, 6);

    const baseNameNoExt = context?.originalFileName
      ? slugifySegment(path.parse(context.originalFileName).name, 42)
      : 'tai_lieu';
    const storedName = `${yyyy}${mm}${dd}_${hh}${min}_${baseNameNoExt}_${shortId}${extension}`;

    let relativeSegments: string[];
    if (context?.taskCode) {
      const topBranch = context.isRecurringWeekly
        ? '02_CONG_VIEC_DINH_KY_HANG_TUAN'
        : '01_CONG_VIEC_THEO_PHONG_BAN';
      const deptFolder =
        (context.departmentCode && DEPARTMENT_FOLDER_MAP[context.departmentCode]) || 'CHUNG_CONG_TY';
      const titleSlug = context.taskTitle ? `_${slugifySegment(context.taskTitle, 36)}` : '';
      const taskFolder = `${slugifySegment(context.taskCode, 24)}${titleSlug}`;
      const catFolder =
        (context.fileCategory && CATEGORY_FOLDER_MAP[context.fileCategory]) || '04_Bao_Cao_Ket_Qua';

      relativeSegments = [topBranch, deptFolder, yyyy, `Thang_${mm}`, taskFolder, catFolder, storedName];
    } else {
      relativeSegments = ['03_BAO_CAO_TONG_HOP_THEO_THANG', yyyy, `Thang_${mm}`, storedName];
    }

    const relativePath = relativeSegments.join('/');
    const fullPath = this.assertSafePath(path.join(...relativeSegments));
    await fs.promises.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.promises.writeFile(fullPath, buffer);

    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

    return {
      provider: this.providerType,
      storedName,
      storagePath: relativePath,
      sha256Hash,
    };
  }

  async getReadStream(storagePath: string): Promise<Readable> {
    const safePath = this.assertSafePath(storagePath);
    await fs.promises.access(safePath, fs.constants.R_OK);
    return fs.createReadStream(safePath);
  }

  async archiveToTrash(storagePath: string): Promise<string | null> {
    const safePath = this.assertSafePath(storagePath);
    try {
      await fs.promises.access(safePath, fs.constants.F_OK);
    } catch {
      return null;
    }
    const { yyyy, mm } = getVnTimeParts();
    const trashRel = ['04_THUNG_RAC_LUU_TRU', yyyy, `Thang_${mm}`, path.basename(safePath)].join('/');
    const trashFull = this.assertSafePath(trashRel);
    await fs.promises.mkdir(path.dirname(trashFull), { recursive: true });
    try {
      await fs.promises.rename(safePath, trashFull);
    } catch {
      await fs.promises.copyFile(safePath, trashFull);
      await fs.promises.unlink(safePath).catch(() => {});
    }
    return trashRel;
  }

  async delete(storagePath: string): Promise<void> {
    const safePath = this.assertSafePath(storagePath);
    try {
      await fs.promises.unlink(safePath);
    } catch {
      // Ignore if file was already removed from disk
    }
  }
}

let cachedProvider: IStorageProvider | null = null;

export function getStorageProvider(): IStorageProvider {
  if (!cachedProvider) {
    cachedProvider = new LocalStorageProvider();
  }
  return cachedProvider;
}
