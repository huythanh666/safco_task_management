import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middlewares/auth';
import { requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { RolesController } from './roles.controller';

const router = Router();

const updatePermsSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({ permissionIds: z.array(z.number().int().positive()) }),
});

router.get('/roles', authenticate, RolesController.listRoles);
router.get('/permissions', authenticate, RolesController.listPermissions);
router.put(
  '/roles/:id/permissions',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(updatePermsSchema),
  RolesController.updateRolePermissions
);

export default router;
