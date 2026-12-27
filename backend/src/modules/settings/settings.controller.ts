import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { SettingsService } from './settings.service';

export class SettingsController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const category = req.query.category ? String(req.query.category) : undefined;
      const data = await SettingsService.list(category);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async upsert(req: Request, res: Response, next: NextFunction) {
    try {
      const { settingKey, settingValue, category, description } = req.body;
      const data = await SettingsService.upsert(
        settingKey,
        settingValue,
        category,
        description,
        req.user!.id,
        res.locals.requestId
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
}
