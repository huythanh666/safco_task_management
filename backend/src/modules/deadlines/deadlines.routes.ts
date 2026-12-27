import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { DeadlinesController } from './deadlines.controller';

const router = Router();

const createHolidaySchema = z.object({
  body: z.object({
    holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng ngày YYYY-MM-DD'),
    name: z.string().min(2).max(150).trim(),
    isRecurring: z.boolean().optional().default(false),
  }),
});

router.get('/deadlines/dashboard', authenticate, DeadlinesController.dashboard);
router.get('/settings/holidays', authenticate, DeadlinesController.listHolidays);
router.post(
  '/settings/holidays',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(createHolidaySchema),
  DeadlinesController.createHoliday
);
router.delete(
  '/settings/holidays/:id',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  DeadlinesController.deleteHoliday
);

export default router;
