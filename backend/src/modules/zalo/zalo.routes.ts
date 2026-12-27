import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { ZaloController } from './zalo.controller';
import { linkEmployeeZaloSchema, testSendZaloSchema, updateZaloConfigSchema } from './zalo.schema';

const router = Router();

// Public Zalo OA Webhook (protected by MAC signature verification inside ZaloService)
router.post('/webhooks/zalo', ZaloController.webhook);

// OAuth callback (from Zalo OA redirect)
router.get('/zalo/oauth/callback', ZaloController.oauthCallback);

// Protected Management Routes
router.get('/zalo/config', authenticate, requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR), ZaloController.getConfig);
router.put(
  '/zalo/config',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(updateZaloConfigSchema),
  ZaloController.updateConfig
);
router.get('/zalo/oauth/url', authenticate, requireRoles(RoleCode.SUPER_ADMIN), ZaloController.getOAuthUrl);
router.post('/zalo/oauth/refresh', authenticate, requireRoles(RoleCode.SUPER_ADMIN), ZaloController.refreshToken);
router.get('/zalo/employees', authenticate, requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR), ZaloController.listEmployees);
router.post(
  '/zalo/employees/:userId/link',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(linkEmployeeZaloSchema),
  ZaloController.linkEmployee
);
router.delete(
  '/zalo/employees/:userId/link',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  ZaloController.unlinkEmployee
);
router.post(
  '/zalo/test-send',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR),
  validate(testSendZaloSchema),
  ZaloController.testSend
);
router.get('/zalo/logs', authenticate, requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR), ZaloController.listLogs);

export default router;
