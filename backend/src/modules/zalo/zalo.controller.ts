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

  static async verifyBot(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.verifyBotConnection(req.user!.id);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async setWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.registerWebhook(
        req.body.url,
        req.body.secretToken,
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async deleteWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.removeWebhook(req.user!.id);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async pollUpdates(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await ZaloService.pollLatestUpdate();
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
      return sendSuccess(res, { message: 'Đã hủy liên kết Zalo chat_id.' });
    } catch (err) {
      next(err);
    }
  }

  static async testSend(req: Request, res: Response, next: NextFunction) {
    try {
      const log = req.body.userId
        ? await ZaloService.dispatchForUser({
            userId: req.body.userId,
            text: req.body.message,
          })
        : await ZaloService.sendDirectToChatId(req.body.chatId, req.body.message, req.user!.id);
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
      const secretHeader = req.header('x-bot-api-secret-token');
      const result = await ZaloService.handleWebhook(req.body ?? {}, secretHeader);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
}
