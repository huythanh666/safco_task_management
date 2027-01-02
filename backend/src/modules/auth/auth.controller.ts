import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { sendSuccess } from '../../utils/response';
import { AuthService } from './auth.service';

const REFRESH_COOKIE_NAME = 'safco_refresh_token';

function getCookieOptions() {
  const isProd = env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
    path: '/api/v1/auth',
  };
}

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...getCookieOptions(),
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  });
}

export class AuthController {
  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body;
      const result = await AuthService.login(email, password, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        requestId: res.locals.requestId,
      });
      setRefreshCookie(res, result.refreshToken);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.body.refreshToken || req.cookies?.[REFRESH_COOKIE_NAME];
      const result = await AuthService.refresh(token, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        requestId: res.locals.requestId,
      });
      setRefreshCookie(res, result.refreshToken);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.body?.refreshToken || req.cookies?.[REFRESH_COOKIE_NAME];
      await AuthService.logout(token, req.user?.id, res.locals.requestId);
      res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions());
      return sendSuccess(res, { message: 'Đăng xuất thành công.' });
    } catch (err) {
      next(err);
    }
  }

  static async me(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await AuthService.getMe(req.user!.id);
      return sendSuccess(res, profile);
    } catch (err) {
      next(err);
    }
  }

  static async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { currentPassword, newPassword } = req.body;
      await AuthService.changePassword(req.user!.id, currentPassword, newPassword, res.locals.requestId);
      res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions());
      return sendSuccess(res, { message: 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại.' });
    } catch (err) {
      next(err);
    }
  }

  static async forgotPasswordRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await AuthService.requestPasswordResetOtp(req.body.email, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async forgotPasswordVerify(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await AuthService.verifyPasswordResetOtp(req.body.email, req.body.otp, req.body.newPassword, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
