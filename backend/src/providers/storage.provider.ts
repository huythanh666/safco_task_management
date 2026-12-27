import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { StorageProviderType } from '@prisma/client';
import { env } from '../config/env';

export interface StoredFileResult {
  provider: StorageProviderType;
  storedName: string;
  storagePath: string;
  sha256Hash: string;
}

export interface IStorageProvider {
  readonly providerType: StorageProviderType;
  save(buffer: Buffer, extension: string): Promise<StoredFileResult>;
  getReadStream(storagePath: string): Promise<Readable>;
  delete(storagePath: string): Promise<void>;
}

export class LocalStorageProvider implements IStorageProvider {
  public readonly providerType = StorageProviderType.LOCAL;
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(process.cwd(), rootDir ?? env.LOCAL_STORAGE_DIR);
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  async save(buffer: Buffer, extension: string): Promise<StoredFileResult> {
    const now = new Date();
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const subDir = path.join(this.rootDir, yyyy, mm);
    await fs.promises.mkdir(subDir, { recursive: true });

    const storedName = `${crypto.randomUUID()}${extension}`;
    const relativePath = path.join(yyyy, mm, storedName);
    const fullPath = path.join(this.rootDir, relativePath);

    await fs.promises.writeFile(fullPath, buffer);
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

    return {
      provider: this.providerType,
      storedName,
      storagePath: relativePath.replace(/\\/g, '/'),
      sha256Hash,
    };
  }

  async getReadStream(storagePath: string): Promise<Readable> {
    const safePath = path.resolve(this.rootDir, storagePath);
    if (!safePath.startsWith(this.rootDir)) {
      throw new Error('Invalid storage path traversal attempt');
    }
    await fs.promises.access(safePath, fs.constants.R_OK);
    return fs.createReadStream(safePath);
  }

  async delete(storagePath: string): Promise<void> {
    const safePath = path.resolve(this.rootDir, storagePath);
    if (!safePath.startsWith(this.rootDir)) return;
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
    // S3StorageProvider can be wired here when STORAGE_PROVIDER=S3 in production
    cachedProvider = new LocalStorageProvider();
  }
  return cachedProvider;
}
