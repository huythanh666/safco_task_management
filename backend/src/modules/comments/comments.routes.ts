import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { CommentsController } from './comments.controller';
import { createCommentSchema, updateCommentSchema } from './comments.schema';

const router = Router();

router.get('/tasks/:taskId/comments', authenticate, CommentsController.listByTask);
router.post('/tasks/:taskId/comments', authenticate, validate(createCommentSchema), CommentsController.create);
router.patch('/comments/:id', authenticate, validate(updateCommentSchema), CommentsController.update);
router.delete('/comments/:id', authenticate, CommentsController.remove);

export default router;
