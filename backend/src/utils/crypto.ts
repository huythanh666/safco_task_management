import crypto from 'crypto';
import { env } from '../config/env';

function getKeyBuffer(): Buffer {
  // Derive deterministic 32-byte key from ENCRYPTION_KEY env variable
  return crypto.createHash('sha256').update(env.ENCRYPTION_KEY).digest();
}

export function encryptSecret(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(cipherText: string): string {
  const parts = cipherText.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }
  const iv = Buffer.from(parts[0], 'base64');
  const authTag = Buffer.from(parts[1], 'base64');
  const data = Buffer.from(parts[2], 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', getKeyBuffer(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function computeZaloWebhookMac(
  appId: string,
  rawBody: string,
  timestamp: string,
  webhookSecret: string
): string {
  const payload = `${appId}${rawBody}${timestamp}${webhookSecret}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}
