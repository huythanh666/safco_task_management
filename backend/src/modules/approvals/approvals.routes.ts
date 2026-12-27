import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { ApprovalsController } from './approvals.controller';
import {
  decideApprovalSchema,
  rejectApprovalSchema,
  requestSubtaskExtensionSchema,
  requestTaskExtensionSchema,
} from './approvals.schema';

const router = Router();

router.get('/approvals', authenticate, ApprovalsController.list);
router.post(
  '/tasks/:taskId/deadline-extensions',
  authenticate,
  validate(requestTaskExtensionSchema),
  ApprovalsController.requestTaskExtension
);
router.post(
  '/subtasks/:subtaskId/deadline-extensions',
  authenticate,
  validate(requestSubtaskExtensionSchema),
  ApprovalsController.requestSubtaskExtension
);
router.post('/approvals/:id/approve', authenticate, validate(decideApprovalSchema), ApprovalsController.approve);
router.post('/approvals/:id/reject', authenticate, validate(rejectApprovalSchema), ApprovalsController.reject);

export default router;
