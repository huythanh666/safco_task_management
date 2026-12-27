import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requirePermissions } from '../../middlewares/rbac';
import { AuditController } from './audit.controller';

const router = Router();

router.get('/', authenticate, requirePermissions('audit:read'), AuditController.list);

export default router;
