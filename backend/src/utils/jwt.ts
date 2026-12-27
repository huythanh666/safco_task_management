import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessTokenPayload {
  sub: number;
  email: string;
  roles: string[];
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as unknown as AccessTokenPayload;
  return {
    sub: Number(decoded.sub),
    email: decoded.email,
    roles: Array.isArray(decoded.roles) ? decoded.roles : [],
  };
}

export function generateOpaqueRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateTokenFamilyId(): string {
  return crypto.randomUUID();
}

export function getRefreshTokenExpiresAt(): Date {
  const now = new Date();
  now.setDate(now.getDate() + env.JWT_REFRESH_EXPIRES_DAYS);
  return now;
}
