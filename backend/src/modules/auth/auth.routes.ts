import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { authRateLimiter, refreshRateLimiter } from '../../middlewares/rateLimiter';
import { validate } from '../../middlewares/validate';
import { AuthController } from './auth.controller';
import {
  changePasswordSchema,
  forgotPasswordRequestSchema,
  forgotPasswordVerifySchema,
  loginSchema,
  refreshSchema,
} from './auth.schema';

const router = Router();

router.post('/login', authRateLimiter, validate(loginSchema), AuthController.login);
router.post('/refresh', refreshRateLimiter, validate(refreshSchema), AuthController.refresh);
router.post(
  '/forgot-password/request',
  authRateLimiter,
  validate(forgotPasswordRequestSchema),
  AuthController.forgotPasswordRequest
);
router.post(
  '/forgot-password/verify',
  authRateLimiter,
  validate(forgotPasswordVerifySchema),
  AuthController.forgotPasswordVerify
);
router.post('/logout', authenticate, AuthController.logout);
router.get('/me', authenticate, AuthController.me);
router.patch('/change-password', authenticate, validate(changePasswordSchema), AuthController.changePassword);

export default router;
