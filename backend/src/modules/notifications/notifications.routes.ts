import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { NotificationsController } from './notifications.controller';

const router = Router();

router.get('/', authenticate, NotificationsController.list);
router.patch('/read-all', authenticate, NotificationsController.markAllRead);
router.patch('/:id/read', authenticate, NotificationsController.markRead);

export default router;
