import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { SubtasksController } from './subtasks.controller';
import {
  createSubtaskSchema,
  requestSubtaskRevisionSchema,
  reviewSubtaskSchema,
  submitSubtaskSchema,
  updateSubtaskProgressSchema,
  updateSubtaskSchema,
} from './subtasks.schema';

const router = Router();

router.get('/tasks/:taskId/subtasks', authenticate, SubtasksController.listByTask);
router.post('/tasks/:taskId/subtasks', authenticate, validate(createSubtaskSchema), SubtasksController.create);

router.get('/subtasks/:id', authenticate, SubtasksController.getById);
router.patch('/subtasks/:id', authenticate, validate(updateSubtaskSchema), SubtasksController.update);
router.post('/subtasks/:id/accept', authenticate, SubtasksController.accept);
router.patch('/subtasks/:id/progress', authenticate, validate(updateSubtaskProgressSchema), SubtasksController.updateProgress);
router.post('/subtasks/:id/submit', authenticate, validate(submitSubtaskSchema), SubtasksController.submit);
router.post('/subtasks/:id/approve', authenticate, validate(reviewSubtaskSchema), SubtasksController.approve);
router.post('/subtasks/:id/request-revision', authenticate, validate(requestSubtaskRevisionSchema), SubtasksController.requestRevision);

export default router;
