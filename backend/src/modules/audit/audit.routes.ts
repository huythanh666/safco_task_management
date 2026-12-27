import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requirePermissions, requireRoles } from '../../middlewares/rbac';
import { AuditController } from './audit.controller';

const router = Router();

router.get('/', authenticate, requirePermissions('audit:read'), AuditController.list);
router.get('/login-history', authenticate, requirePermissions('audit:read'), AuditController.loginHistory);
router.get('/sessions', authenticate, requirePermissions('audit:read'), AuditController.activeSessions);
router.post('/sessions/:id/revoke', authenticate, requireRoles(RoleCode.SUPER_ADMIN), AuditController.revokeSession);

export default router;
