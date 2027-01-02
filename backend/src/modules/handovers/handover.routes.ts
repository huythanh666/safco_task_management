import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { HandoverController } from './handover.controller';
import {
  createHandoverSchema,
  pendingTasksParamSchema,
  workloadOverviewQuerySchema,
} from './handover.schema';

const router = Router();
const managerGuard = requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR, RoleCode.DEPARTMENT_LEAD);

router.get(
  '/workload/overview',
  authenticate,
  managerGuard,
  validate(workloadOverviewQuerySchema),
  HandoverController.workloadOverview
);

router.get(
  '/handovers/pending/:userId',
  authenticate,
  managerGuard,
  validate(pendingTasksParamSchema),
  HandoverController.pendingWork
);

router.post(
  '/handovers',
  authenticate,
  managerGuard,
  validate(createHandoverSchema),
  HandoverController.create
);

router.get('/handovers/history', authenticate, managerGuard, HandoverController.history);

export default router;
