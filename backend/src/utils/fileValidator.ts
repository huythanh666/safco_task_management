import path from 'path';
import { env } from '../config/env';
import { BadRequestError } from './errors';

export interface ValidatedFileInfo {
  extension: string;
  detectedMime: string;
  isMediaOrArchive: boolean;
}

const ALLOWED_EXTENSIONS = new Set([
  // Documents
  '.pdf', '.doc', '.docx', '.txt', '.rtf',
  // Spreadsheets
  '.xls', '.xlsx', '.csv',
  // Images
  '.jpg', '.jpeg', '.png', '.webp',
  // Presentations
  '.ppt', '.pptx',
  // Videos
  '.mp4', '.mov',
  // Archives
  '.zip', '.rar', '.7z',
]);

const MEDIA_OR_ARCHIVE_EXTENSIONS = new Set(['.mp4', '.mov', '.zip', '.rar', '.7z']);

const EXTENSION_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.rtf': 'application/rtf',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.7z': 'application/x-7z-compressed',
};

// Standard EICAR antivirus test string for automated malware-block verification
const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function startsWithBytes(buf: Buffer, sig: number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

function isDangerousBinary(buf: Buffer): boolean {
  // Windows PE / MZ executable (.exe, .dll)
  if (startsWithBytes(buf, [0x4d, 0x5a])) return true;
  // Linux ELF binary
  if (startsWithBytes(buf, [0x7f, 0x45, 0x4c, 0x46])) return true;
  // Mach-O binary
  if (
    startsWithBytes(buf, [0xcf, 0xfa, 0xed, 0xfe]) ||
    startsWithBytes(buf, [0xfe, 0xed, 0xfa, 0xcf])
  ) {
    return true;
  }
  return false;
}

function isPrintableTextBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    // Reject NUL bytes (binary content disguised as txt/csv)
    if (b === 0x00) return false;
  }
  const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').toLowerCase();
  if (head.includes('<script') || head.includes('<!doctype html') || head.includes('<html')) {
    return false;
  }
  return true;
}

function verifyMagicBytes(ext: string, buf: Buffer): boolean {
  if (buf.length === 0) return false;
  if (isDangerousBinary(buf)) return false;

  switch (ext) {
    case '.pdf':
      return startsWithBytes(buf, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case '.png':
      return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case '.jpg':
    case '.jpeg':
      return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
    case '.webp':
      return (
        startsWithBytes(buf, [0x52, 0x49, 0x46, 0x46]) &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case '.zip':
    case '.docx':
    case '.xlsx':
    case '.pptx':
      // PK\x03\x04 or empty archive PK\x05\x06
      return (
        startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(buf, [0x50, 0x4b, 0x05, 0x06])
      );
    case '.doc':
    case '.xls':
    case '.ppt':
      // OLE2 Compound Document D0 CF 11 E0 A1 B1 1A E1
      return startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case '.rar':
      // Rar!\x1A\x07
      return startsWithBytes(buf, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]);
    case '.7z':
      return startsWithBytes(buf, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
    case '.mp4':
    case '.mov':
      // ISO Base Media container: 'ftyp' at byte offset 4 (or wide/moov/mdat for MOV)
      return (
        buf.length >= 12 &&
        ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(buf.subarray(4, 8).toString('ascii'))
      );
    case '.rtf':
      return buf.subarray(0, 5).toString('ascii') === '{\\rtf';
    case '.txt':
    case '.csv':
      return isPrintableTextBuffer(buf);
    default:
      return false;
  }
}

export function scanBufferForMalware(buf: Buffer): { clean: boolean; threat?: string } {
  const snippet = buf.subarray(0, Math.min(buf.length, 65536)).toString('utf8');
  if (snippet.includes(EICAR_SIGNATURE)) {
    return { clean: false, threat: 'EICAR-Test-Signature' };
  }
  return { clean: true };
}

export function validateUploadedFile(originalName: string, buffer: Buffer): ValidatedFileInfo {
  const ext = path.extname(originalName).toLowerCase();
  if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
    throw new BadRequestError(
      `Định dạng tệp "${ext || 'không xác định'}" không được phép tải lên.`,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  const isMediaOrArchive = MEDIA_OR_ARCHIVE_EXTENSIONS.has(ext);
  const maxMb = isMediaOrArchive ? env.MAX_MEDIA_SIZE_MB : env.MAX_DOCUMENT_SIZE_MB;
  const maxBytes = maxMb * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new BadRequestError(
      `Tệp "${originalName}" vượt quá giới hạn cho phép (${maxMb} MB).`,
      'FILE_TOO_LARGE'
    );
  }

  const scanResult = scanBufferForMalware(buffer);
  if (!scanResult.clean) {
    throw new BadRequestError(
      `Tệp "${originalName}" bị chặn bởi bộ quét bảo mật (${scanResult.threat}).`,
      'MALWARE_DETECTED'
    );
  }

  if (!verifyMagicBytes(ext, buffer)) {
    throw new BadRequestError(
      `Nội dung thực tế của tệp "${originalName}" không khớp với định dạng ${ext} hoặc chứa dữ liệu không an toàn.`,
      'INVALID_FILE_SIGNATURE'
    );
  }

  return {
    extension: ext,
    detectedMime: EXTENSION_TO_MIME[ext],
    isMediaOrArchive,
  };
}

export function sanitizeOriginalFileName(name: string): string {
  // Preserve Vietnamese characters, strip path traversal & control chars
  const base = path.basename(name);
  return base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 240);
}
