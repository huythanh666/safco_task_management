import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { SettingsController } from './settings.controller';

const router = Router();

const upsertSettingSchema = z.object({
  body: z.object({
    settingKey: z.string().min(2).max(100),
    settingValue: z.unknown(),
    category: z.string().min(2).max(50).default('GENERAL'),
    description: z.string().max(255).optional(),
  }),
});

router.get('/', authenticate, SettingsController.list);
router.put(
  '/',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(upsertSettingSchema),
  SettingsController.upsert
);

export default router;
