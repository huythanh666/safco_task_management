import { DeliveryStatus, NotificationChannel } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { ZaloService } from './zalo.service';

export class ZaloController {
  static async getConfig(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.getConfigSafe();
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async updateConfig(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.updateConfig(req.body, req.user!.id, res.locals.requestId);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async getOAuthUrl(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.getOAuthUrl();
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async oauthCallback(req: Request, res: Response, next: NextFunction) {
    try {
      const code = String(req.query.code || '');
      const data = await ZaloService.handleOAuthCallback(code, req.user?.id);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async refreshToken(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.refreshToken(req.user!.id);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async listEmployees(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.listEmployeesWithZalo();
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async linkEmployee(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.linkEmployee(
        Number(req.params.userId),
        req.body,
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async unlinkEmployee(req: Request, res: Response, next: NextFunction) {
    try {
      await ZaloService.unlinkEmployee(Number(req.params.userId), req.user!.id, res.locals.requestId);
      return sendSuccess(res, { message: 'Đã hủy liên kết Zalo UID.' });
    } catch (err) {
      next(err);
    }
  }

  static async testSend(req: Request, res: Response, next: NextFunction) {
    try {
      const log = await ZaloService.dispatchForUser({
        userId: req.body.userId,
        text: req.body.message,
        templateId: req.body.templateId,
      });
      return sendSuccess(res, log);
    } catch (err) {
      next(err);
    }
  }

  static async listLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
      const channel = req.query.channel as NotificationChannel | undefined;
      const status = req.query.status as DeliveryStatus | undefined;

      const { items, total } = await ZaloService.listLogs({ page, limit, channel, status });
      return sendPaginated(res, items, { page, limit, total });
    } catch (err) {
      next(err);
    }
  }

  static async webhook(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const sig = req.header('x-zevent-signature') || req.header('x-zalo-signature');
      const result = await ZaloService.handleWebhook(req.body ?? {}, rawBody, sig);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
}
