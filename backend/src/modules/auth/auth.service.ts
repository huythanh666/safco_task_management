import { UserStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/prisma';
import { BadRequestError, UnauthorizedError } from '../../utils/errors';
import {
  generateOpaqueRefreshToken,
  generateTokenFamilyId,
  getRefreshTokenExpiresAt,
  hashToken,
  signAccessToken,
} from '../../utils/jwt';
import { AuditService } from '../audit/audit.service';
import { AuthRepository } from './auth.repository';

function formatUserProfile(user: NonNullable<Awaited<ReturnType<typeof AuthRepository.findUserById>>>) {
  const roles = user.userRoles.map((ur) => ur.role.code);
  const permSet = new Set<string>();
  for (const ur of user.userRoles) {
    for (const rp of ur.role.rolePermissions) {
      permSet.add(rp.permission.code);
    }
  }
  return {
    id: user.id,
    employeeCode: user.employeeCode,
    fullName: user.fullName,
    jobTitle: user.jobTitle,
    hierarchyLevel: user.hierarchyLevel,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    status: user.status,
    roles,
    permissions: Array.from(permSet),
    departments: user.departmentMembers.map((dm) => ({
      ...dm.department,
      isPrimary: dm.isPrimary,
    })),
    ledDepartments: user.ledDepartments,
  };
}

export class AuthService {
  static async login(
    email: string,
    password: string,
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    const user = await AuthRepository.findUserByEmail(email);
    if (!user) {
      await AuditService.log({
        actorId: null,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: null,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        requestId: context.requestId,
        metadata: { attemptedLogin: email, reason: 'ACCOUNT_NOT_FOUND' },
      });
      throw new UnauthorizedError('Tên đăng nhập hoặc mật khẩu không chính xác.', 'INVALID_CREDENTIALS');
    }

    if (user.status !== UserStatus.ACTIVE) {
      await AuditService.log({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        requestId: context.requestId,
        metadata: { attemptedLogin: email, reason: 'ACCOUNT_INACTIVE' },
      });
      throw new UnauthorizedError('Tài khoản đã bị vô hiệu hóa hoặc khóa.', 'ACCOUNT_INACTIVE');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      await AuditService.log({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        requestId: context.requestId,
        metadata: { attemptedLogin: email, reason: 'WRONG_PASSWORD' },
      });
      throw new UnauthorizedError('Tên đăng nhập hoặc mật khẩu không chính xác.', 'INVALID_CREDENTIALS');
    }

    const profile = formatUserProfile(user);
    const accessToken = signAccessToken({ sub: user.id, email: user.email, roles: profile.roles });
    const rawRefreshToken = generateOpaqueRefreshToken();
    const familyId = generateTokenFamilyId();

    await prisma.$transaction([
      prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawRefreshToken),
          familyId,
          expiresAt: getRefreshTokenExpiresAt(),
          ipAddress: context.ipAddress,
          userAgent: context.userAgent?.slice(0, 500),
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    await AuditService.log({
      actorId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
      metadata: { loginIdentifier: email },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: profile,
    };
  }

  static async refresh(
    rawRefreshToken: string,
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    if (!rawRefreshToken) {
      throw new UnauthorizedError('Thiếu refresh token.', 'MISSING_REFRESH_TOKEN');
    }

    const tokenHash = hashToken(rawRefreshToken);
    const existing = await AuthRepository.findRefreshTokenByHash(tokenHash);
    if (!existing) {
      throw new UnauthorizedError('Refresh token không hợp lệ.', 'INVALID_REFRESH_TOKEN');
    }

    // Detect refresh token reuse -> revoke entire family immediately!
    if (existing.revokedAt) {
      await AuthRepository.revokeTokenFamily(existing.familyId);
      await AuditService.log({
        actorId: existing.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        resourceType: 'RefreshToken',
        resourceId: existing.id,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        requestId: context.requestId,
        metadata: { familyId: existing.familyId },
      });
      throw new UnauthorizedError(
        'Phát hiện tái sử dụng refresh token. Toàn bộ phiên đã bị thu hồi.',
        'TOKEN_REUSE_DETECTED'
      );
    }

    if (existing.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedError('Refresh token đã hết hạn.', 'REFRESH_TOKEN_EXPIRED');
    }

    const user = await AuthRepository.findUserById(existing.userId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedError('Tài khoản không khả dụng.');
    }

    const profile = formatUserProfile(user);
    const newAccessToken = signAccessToken({ sub: user.id, email: user.email, roles: profile.roles });
    const newRawRefreshToken = generateOpaqueRefreshToken();
    const newTokenHash = hashToken(newRawRefreshToken);

    await prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: newTokenHash,
          familyId: existing.familyId,
          expiresAt: getRefreshTokenExpiresAt(),
          ipAddress: context.ipAddress,
          userAgent: context.userAgent?.slice(0, 500),
        },
      });
      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRawRefreshToken,
      user: profile,
    };
  }

  static async logout(rawRefreshToken?: string, actorId?: number, requestId?: string) {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      const existing = await AuthRepository.findRefreshTokenByHash(tokenHash);
      if (existing && !existing.revokedAt) {
        await prisma.refreshToken.update({
          where: { id: existing.id },
          data: { revokedAt: new Date() },
        });
      }
    }
    if (actorId) {
      await AuditService.log({
        actorId,
        action: 'AUTH_LOGOUT',
        resourceType: 'User',
        resourceId: actorId,
        requestId,
      });
    }
  }

  static async getMe(userId: number) {
    const user = await AuthRepository.findUserById(userId);
    if (!user) throw new UnauthorizedError();
    return formatUserProfile(user);
  }

  static async changePassword(userId: number, currentPassword: string, newPassword: string, requestId?: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedError();

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      throw new BadRequestError('Mật khẩu hiện tại không đúng.', 'INVALID_CURRENT_PASSWORD');
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { passwordHash: newHash } }),
      prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);

    await AuditService.log({
      actorId: userId,
      action: 'AUTH_PASSWORD_CHANGED',
      resourceType: 'User',
      resourceId: userId,
      requestId,
    });
  }
}
