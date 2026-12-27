import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { authRateLimiter } from '../../middlewares/rateLimiter';
import { validate } from '../../middlewares/validate';
import { AuthController } from './auth.controller';
import { changePasswordSchema, loginSchema, refreshSchema } from './auth.schema';

const router = Router();

router.post('/login', authRateLimiter, validate(loginSchema), AuthController.login);
router.post('/refresh', authRateLimiter, validate(refreshSchema), AuthController.refresh);
router.post('/logout', authenticate, AuthController.logout);
router.get('/me', authenticate, AuthController.me);
router.patch('/change-password', authenticate, validate(changePasswordSchema), AuthController.changePassword);

export default router;
