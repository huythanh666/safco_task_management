import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requirePermissions, requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { UsersController } from './users.controller';
import {
  assignRolesSchema,
  createUserSchema,
  listUsersSchema,
  resetUserPasswordSchema,
  updateProfileSchema,
  updateUserSchema,
} from './users.schema';

const router = Router();

router.get('/', authenticate, requirePermissions('user:read'), validate(listUsersSchema), UsersController.list);
router.patch('/me/profile', authenticate, validate(updateProfileSchema), UsersController.updateProfile);
router.get('/:id', authenticate, requirePermissions('user:read'), UsersController.getById);
router.post(
  '/',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(createUserSchema),
  UsersController.create
);
router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(updateUserSchema),
  UsersController.update
);
router.put(
  '/:id/roles',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(assignRolesSchema),
  UsersController.assignRoles
);
router.post(
  '/:id/reset-password',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.DIRECTOR),
  validate(resetUserPasswordSchema),
  UsersController.resetPassword
);
router.delete('/:id', authenticate, requireRoles(RoleCode.SUPER_ADMIN), UsersController.remove);

export default router;
