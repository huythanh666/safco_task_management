import { RoleCode } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { requirePermissions, requireRoles } from '../../middlewares/rbac';
import { validate } from '../../middlewares/validate';
import { DepartmentsController } from './departments.controller';
import {
  addDepartmentMemberSchema,
  createDepartmentSchema,
  updateDepartmentSchema,
} from './departments.schema';

const router = Router();

router.get('/', authenticate, requirePermissions('department:read'), DepartmentsController.list);
router.get('/:id', authenticate, requirePermissions('department:read'), DepartmentsController.getById);
router.post(
  '/',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(createDepartmentSchema),
  DepartmentsController.create
);
router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(updateDepartmentSchema),
  DepartmentsController.update
);
router.post(
  '/:id/members',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  validate(addDepartmentMemberSchema),
  DepartmentsController.addMember
);
router.delete(
  '/:id/members/:userId',
  authenticate,
  requireRoles(RoleCode.SUPER_ADMIN),
  DepartmentsController.removeMember
);

export default router;
