import { HierarchyLevel, RoleCode, UserStatus } from '@prisma/client';
import { z } from 'zod';

export const listUsersSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().trim().optional(),
    departmentId: z.coerce.number().int().positive().optional(),
    role: z.nativeEnum(RoleCode).optional(),
    hierarchyLevel: z.nativeEnum(HierarchyLevel).optional(),
    status: z.nativeEnum(UserStatus).optional(),
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    employeeCode: z.string().min(2).max(50).trim(),
    fullName: z.string().min(2).max(150).trim(),
    jobTitle: z.string().max(100).trim().optional().nullable(),
    hierarchyLevel: z.nativeEnum(HierarchyLevel).default(HierarchyLevel.STAFF),
    email: z.string().min(2, 'Tên đăng nhập tối thiểu 2 ký tự').max(150).trim().toLowerCase(),
    phone: z.string().max(30).trim().optional().nullable(),
    password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự'),
    roles: z.array(z.nativeEnum(RoleCode)).min(1),
    departmentIds: z.array(z.number().int().positive()).optional().default([]),
    primaryDepartmentId: z.number().int().positive().optional().nullable(),
  }),
});

export const updateUserSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    fullName: z.string().min(2).max(150).trim().optional(),
    jobTitle: z.string().max(100).trim().optional().nullable(),
    hierarchyLevel: z.nativeEnum(HierarchyLevel).optional(),
    phone: z.string().max(30).trim().optional().nullable(),
    avatarUrl: z.string().max(500).optional().nullable(),
    status: z.nativeEnum(UserStatus).optional(),
    password: z.string().min(8).optional(),
    roles: z.array(z.nativeEnum(RoleCode)).min(1).optional(),
    departmentIds: z.array(z.number().int().positive()).optional(),
    primaryDepartmentId: z.number().int().positive().optional().nullable(),
  }),
});

export const updateProfileSchema = z.object({
  body: z.object({
    fullName: z.string().min(2).max(150).trim().optional(),
    phone: z.string().max(30).trim().optional().nullable(),
    avatarUrl: z.string().max(500).optional().nullable(),
  }),
});

export const assignRolesSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    roles: z.array(z.nativeEnum(RoleCode)).min(1),
  }),
});

export const resetUserPasswordSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z
    .object({
      newPassword: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự').max(128).optional(),
      notifyZalo: z.boolean().optional().default(true),
    })
    .optional()
    .default({}),
});
