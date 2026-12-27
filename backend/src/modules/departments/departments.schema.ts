import { z } from 'zod';

export const createDepartmentSchema = z.object({
  body: z.object({
    code: z.string().min(2).max(50).trim().toUpperCase(),
    name: z.string().min(2).max(150).trim(),
    description: z.string().max(1000).optional().nullable(),
    parentDepartmentId: z.number().int().positive().optional().nullable(),
    leadUserId: z.number().int().positive(),
    memberIds: z.array(z.number().int().positive()).optional().default([]),
  }),
});

export const updateDepartmentSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    name: z.string().min(2).max(150).trim().optional(),
    description: z.string().max(1000).optional().nullable(),
    parentDepartmentId: z.number().int().positive().optional().nullable(),
    leadUserId: z.number().int().positive().optional(),
    isActive: z.boolean().optional(),
  }),
});

export const addDepartmentMemberSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    userId: z.number().int().positive(),
    isPrimary: z.boolean().optional().default(false),
  }),
});
