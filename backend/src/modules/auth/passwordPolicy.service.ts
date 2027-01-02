import { Prisma } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../config/prisma';

const POLICY_CATEGORY = 'AUTH_SECURITY';
const OTP_CATEGORY = 'PASSWORD_RESET_OTP';
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;

interface PasswordPolicyState {
  mustChangePassword: boolean;
  updatedAt: string;
}

interface PasswordOtpRecord {
  userId: number;
  otpHash: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

function policyKey(userId: number) {
  return `pwd_policy_${userId}`;
}

function otpKey(userId: number) {
  return `pwd_otp_${userId}`;
}

function hashOtp(otp: string): string {
  return crypto.createHash('sha256').update(`safco-otp:${otp}`).digest('hex');
}

export class PasswordPolicyService {
  static async getPolicy(userId: number): Promise<PasswordPolicyState | null> {
    const row = await prisma.systemSetting.findUnique({ where: { settingKey: policyKey(userId) } });
    if (!row) return null;
    return row.settingValue as unknown as PasswordPolicyState;
  }

  static async setMustChangePassword(userId: number, mustChange: boolean, actorId?: number) {
    const val: PasswordPolicyState = {
      mustChangePassword: mustChange,
      updatedAt: new Date().toISOString(),
    };
    await prisma.systemSetting.upsert({
      where: { settingKey: policyKey(userId) },
      update: {
        settingValue: val as unknown as Prisma.InputJsonValue,
        category: POLICY_CATEGORY,
        ...(actorId ? { updatedBy: actorId } : {}),
      },
      create: {
        settingKey: policyKey(userId),
        settingValue: val as unknown as Prisma.InputJsonValue,
        category: POLICY_CATEGORY,
        description: `Trạng thái bắt buộc đổi mật khẩu của user #${userId}`,
        ...(actorId ? { updatedBy: actorId } : {}),
      },
    });
  }

  static async issueOtp(userId: number): Promise<{ otp: string; expiresAt: Date }> {
    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    const val: PasswordOtpRecord = {
      userId,
      otpHash: hashOtp(otp),
      expiresAt: expiresAt.toISOString(),
      attempts: 0,
      createdAt: new Date().toISOString(),
    };
    await prisma.systemSetting.upsert({
      where: { settingKey: otpKey(userId) },
      update: {
        settingValue: val as unknown as Prisma.InputJsonValue,
        category: OTP_CATEGORY,
      },
      create: {
        settingKey: otpKey(userId),
        settingValue: val as unknown as Prisma.InputJsonValue,
        category: OTP_CATEGORY,
        description: `Mã OTP đặt lại mật khẩu cho user #${userId}`,
      },
    });
    return { otp, expiresAt };
  }

  static async verifyAndConsumeOtp(userId: number, otp: string): Promise<{ ok: boolean; reason?: string }> {
    const row = await prisma.systemSetting.findUnique({ where: { settingKey: otpKey(userId) } });
    if (!row) {
      return { ok: false, reason: 'Mã OTP không tồn tại hoặc đã được sử dụng. Vui lòng yêu cầu mã mới.' };
    }

    const rec = row.settingValue as unknown as PasswordOtpRecord;
    if (new Date(rec.expiresAt).getTime() < Date.now()) {
      await prisma.systemSetting.deleteMany({ where: { settingKey: otpKey(userId) } });
      return { ok: false, reason: 'Mã OTP đã hết hạn (quá 10 phút). Vui lòng yêu cầu gửi lại mã mới.' };
    }

    if (rec.attempts >= OTP_MAX_ATTEMPTS) {
      await prisma.systemSetting.deleteMany({ where: { settingKey: otpKey(userId) } });
      return { ok: false, reason: 'Nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu gửi mã OTP mới.' };
    }

    if (rec.otpHash !== hashOtp(otp.trim())) {
      const next: PasswordOtpRecord = { ...rec, attempts: rec.attempts + 1 };
      await prisma.systemSetting.update({
        where: { settingKey: otpKey(userId) },
        data: { settingValue: next as unknown as Prisma.InputJsonValue },
      });
      return {
        ok: false,
        reason: `Mã OTP không chính xác (còn ${Math.max(0, OTP_MAX_ATTEMPTS - next.attempts)} lần thử).`,
      };
    }

    await prisma.systemSetting.deleteMany({ where: { settingKey: otpKey(userId) } });
    return { ok: true };
  }
}
