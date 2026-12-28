import { Router } from 'express';
import multer from 'multer';
import { env } from '../../config/env';
import { authenticate } from '../../middlewares/auth';
import { FilesController } from './files.controller';

const router = Router();

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 10,
    fileSize: Math.max(env.MAX_DOCUMENT_SIZE_MB, env.MAX_MEDIA_SIZE_MB) * 1024 * 1024,
  },
});

router.get('/tasks/:taskId/files', authenticate, FilesController.listByTask);
router.post(
  '/tasks/:taskId/files',
  authenticate,
  uploadMiddleware.array('files', 10),
  FilesController.upload
);
router.get('/files/:id/download', authenticate, FilesController.download);
router.post('/files/:id/review', authenticate, FilesController.review);
router.delete('/files/:id', authenticate, FilesController.remove);

export default router;
