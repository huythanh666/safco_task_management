import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { TasksController } from './tasks.controller';
import {
  addChecklistItemSchema,
  cancelTaskSchema,
  createTaskSchema,
  declineTaskSchema,
  kanbanMoveSchema,
  listTasksSchema,
  redispatchTaskSchema,
  requestRevisionSchema,
  reviewTaskSchema,
  submitTaskSchema,
  updateChecklistItemSchema,
  updateRecurrenceSchema,
  updateTaskProgressSchema,
  updateTaskSchema,
  updateTaskTeamSchema,
} from './tasks.schema';

const router = Router();

router.get('/', authenticate, validate(listTasksSchema), TasksController.list);
router.get('/calendar', authenticate, TasksController.calendar);
router.get('/kanban', authenticate, TasksController.kanban);
router.post(
  '/',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR, RoleCode.DEPARTMENT_LEAD),
  validate(createTaskSchema),
  TasksController.create
);
router.get('/:id', authenticate, TasksController.getById);
router.patch('/:id', authenticate, validate(updateTaskSchema), TasksController.update);
router.post('/:id/accept', authenticate, TasksController.accept);
router.post('/:id/decline', authenticate, validate(declineTaskSchema), TasksController.decline);
router.post('/:id/redispatch', authenticate, validate(redispatchTaskSchema), TasksController.redispatch);
router.patch('/:id/progress', authenticate, validate(updateTaskProgressSchema), TasksController.updateProgress);
router.post('/:id/submit', authenticate, validate(submitTaskSchema), TasksController.submit);
router.post('/:id/approve', authenticate, validate(reviewTaskSchema), TasksController.approve);
router.post('/:id/request-revision', authenticate, validate(requestRevisionSchema), TasksController.requestRevision);
router.post('/:id/cancel', authenticate, validate(cancelTaskSchema), TasksController.cancel);
router.patch('/:id/recurrence', authenticate, validate(updateRecurrenceSchema), TasksController.updateRecurrence);
router.post('/:id/recurrence/trigger', authenticate, TasksController.triggerRecurrence);
router.patch('/:id/team', authenticate, validate(updateTaskTeamSchema), TasksController.updateTeam);
router.patch('/:id/kanban-move', authenticate, validate(kanbanMoveSchema), TasksController.kanbanMove);
router.post('/:id/checklist', authenticate, validate(addChecklistItemSchema), TasksController.addChecklistItem);
router.patch(
  '/:id/checklist/:itemId',
  authenticate,
  validate(updateChecklistItemSchema),
  TasksController.updateChecklistItem
);
router.delete('/:id/checklist/:itemId', authenticate, TasksController.deleteChecklistItem);
router.get('/:id/history', authenticate, TasksController.history);

export default router;
