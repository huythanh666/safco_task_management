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
import { ZaloService } from '../zalo/zalo.service';
import { AuthRepository } from './auth.repository';
import { PasswordPolicyService } from './passwordPolicy.service';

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

    const policy = await PasswordPolicyService.getPolicy(user.id);
    const isAdminAccount = profile.roles.includes('SUPER_ADMIN');
    const isUsingDefaultPwd = password === 'Safco@2027' || password === 'Safco@2026';
    const mustChangePassword =
      policy !== null ? policy.mustChangePassword : !isAdminAccount && isUsingDefaultPwd;

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: { ...profile, mustChangePassword },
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
    const policy = await PasswordPolicyService.getPolicy(userId);
    return {
      ...formatUserProfile(user),
      mustChangePassword: policy?.mustChangePassword ?? false,
    };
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

    await PasswordPolicyService.setMustChangePassword(userId, false, userId);

    await AuditService.log({
      actorId: userId,
      action: 'AUTH_PASSWORD_CHANGED',
      resourceType: 'User',
      resourceId: userId,
      requestId,
    });
  }

  static async requestPasswordResetOtp(
    identifier: string,
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    const user = await prisma.user.findFirst({
      where: {
        deletedAt: null,
        status: UserStatus.ACTIVE,
        OR: [{ email: identifier }, { employeeCode: identifier.toUpperCase() }],
      },
      include: { employeeZaloAccount: true },
    });

    if (!user) {
      throw new BadRequestError(
        'Không tìm thấy tài khoản nhân viên đang hoạt động với tên đăng nhập / mã NV này.',
        'ACCOUNT_NOT_FOUND'
      );
    }

    const zaloChatId = user.employeeZaloAccount?.zaloUserId;
    if (!zaloChatId) {
      throw new BadRequestError(
        'Tài khoản này chưa liên kết Zalo Bot nên không thể nhận mã OTP tự động. Vui lòng nhắn tin với Bot Safco Agent lệnh /link <Mã NV> hoặc liên hệ Admin/IT để đặt lại mật khẩu.',
        'ZALO_NOT_LINKED'
      );
    }

    const { otp } = await PasswordPolicyService.issueOtp(user.id);

    const log = await ZaloService.dispatchForUser({
      userId: user.id,
      text: `SAFCO - MÃ OTP ĐẶT LẠI MẬT KHẨU\n\nXin chào ${user.fullName} (${user.employeeCode}),\nMã OTP xác thực của bạn là: ${otp}\n\nMã có hiệu lực trong 10 phút. Tuyệt đối không chia sẻ mã này cho người khác.`,
    });

    await AuditService.log({
      actorId: user.id,
      action: 'AUTH_PASSWORD_OTP_REQUESTED',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
      metadata: { deliveryStatus: log?.status ?? 'UNKNOWN' },
    });

    return {
      message: `Đã gửi mã OTP 6 chữ số về Zalo (${user.employeeZaloAccount?.zaloDisplayName || 'đã liên kết'}). Vui lòng kiểm tra tin nhắn từ Bot Safco Agent.`,
      zaloDisplayName: user.employeeZaloAccount?.zaloDisplayName ?? null,
      expiresInMinutes: 10,
      deliveryStatus: log?.status ?? 'SENT',
    };
  }

  static async verifyPasswordResetOtp(
    identifier: string,
    otp: string,
    newPassword: string,
    context: { ipAddress?: string; userAgent?: string; requestId?: string }
  ) {
    const user = await prisma.user.findFirst({
      where: {
        deletedAt: null,
        status: UserStatus.ACTIVE,
        OR: [{ email: identifier }, { employeeCode: identifier.toUpperCase() }],
      },
    });

    if (!user) {
      throw new BadRequestError('Tài khoản không tồn tại hoặc đã bị khóa.', 'ACCOUNT_NOT_FOUND');
    }

    const check = await PasswordPolicyService.verifyAndConsumeOtp(user.id, otp);
    if (!check.ok) {
      throw new BadRequestError(check.reason ?? 'Mã OTP không hợp lệ.', 'INVALID_OTP');
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: newHash } }),
      prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);

    await PasswordPolicyService.setMustChangePassword(user.id, false, user.id);

    await AuditService.log({
      actorId: user.id,
      action: 'AUTH_PASSWORD_RESET_BY_OTP',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      requestId: context.requestId,
    });

    return { message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập ngay bằng mật khẩu mới.' };
  }
}
