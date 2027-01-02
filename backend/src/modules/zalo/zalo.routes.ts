import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { ZaloController } from './zalo.controller';
import {
  linkEmployeeZaloSchema,
  setWebhookSchema,
  testSendZaloSchema,
  updateZaloConfigSchema,
} from './zalo.schema';

const router = Router();

// Public Zalo Bot Webhook (verified via X-Bot-Api-Secret-Token header)
router.post('/webhooks/zalo', ZaloController.webhook);

// Protected Management Routes
router.get('/zalo/config', authenticate, requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR), ZaloController.getConfig);
router.put(
  '/zalo/config',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(updateZaloConfigSchema),
  ZaloController.updateConfig
);
router.post('/zalo/verify', authenticate, requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR), ZaloController.verifyBot);
router.post(
  '/zalo/webhook/register',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(setWebhookSchema),
  ZaloController.setWebhook
);
router.delete('/zalo/webhook', authenticate, requireRoles(RoleCode.SUPER_ADMIN), ZaloController.deleteWebhook);
router.post('/zalo/poll-updates', authenticate, requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR), ZaloController.pollUpdates);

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
router.get(
  '/zalo/morning-digest/preview',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR),
  ZaloController.previewMorningDigest
);
router.put(
  '/zalo/morning-digest/config',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR),
  ZaloController.updateMorningDigestConfig
);
router.post(
  '/zalo/morning-digest/trigger',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR),
  ZaloController.triggerMorningDigest
);

export default router;
