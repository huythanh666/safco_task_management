import crypto from 'crypto';
import { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { verifyAccessToken } from '../utils/jwt';

function extractClientIp(req: Request): string {
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
}

function extractAuthenticatedUserKey(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const payload = verifyAccessToken(token);
    if (payload && typeof payload.sub === 'number') {
      return `user:${payload.sub}`;
    }
  } catch {
    // Invalid or expired JWT falls back to IP bucket
  }
  return null;
}

/**
 * Login brute-force protection that works safely behind a shared corporate NAT IP:
 * - Keyed by (IP + normalized login account) so 400 employees logging in at 8:00 AM
 *   from the same SAFCO office IP never lock each other out.
 * - Only FAILED login attempts count (skipSuccessfulRequests: true).
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: env.NODE_ENV === 'test' ? 1000 : 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => {
    const ip = extractClientIp(req);
    const rawAccount =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase().slice(0, 120)
        : 'unknown';
    return `login:${ip}:${rawAccount}`;
  },
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Quá nhiều lần đăng nhập sai cho tài khoản này. Vui lòng thử lại sau 15 phút.',
    },
  },
});

/**
 * Dedicated rate limiter for silent JWT refresh calls so hundreds of office users
 * refreshing access tokens behind one shared NAT IP never hit the strict login cap.
 */
export const refreshRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 5000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => {
    const ip = extractClientIp(req);
    const rawToken =
      (typeof req.body?.refreshToken === 'string' && req.body.refreshToken) ||
      (typeof req.cookies?.refreshToken === 'string' && req.cookies.refreshToken) ||
      '';
    if (rawToken) {
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex').slice(0, 16);
      return `refresh:${tokenHash}`;
    }
    return `refresh-ip:${ip}`;
  },
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Quá nhiều yêu cầu làm mới phiên. Vui lòng thử lại sau ít phút.',
    },
  },
});

/**
 * API rate limiter keyed per authenticated userId (fallback to IP when unauthenticated).
 * Prevents a single corporate office NAT IP from throttling 400 concurrent SAFCO users,
 * while still strictly capping each individual user to 300 req/min.
 */
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: (req) => {
    if (env.NODE_ENV === 'test') return 5000;
    return extractAuthenticatedUserKey(req) ? 300 : 120;
  },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => {
    return extractAuthenticatedUserKey(req) ?? `ip:${extractClientIp(req)}`;
  },
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Tài khoản gửi quá nhiều yêu cầu trong 1 phút. Vui lòng chờ vài giây rồi thử lại.',
    },
  },
});
