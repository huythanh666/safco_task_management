import { TaskPriority, TaskStatus } from '@prisma/client';
import { z } from 'zod';

export const createSubtaskSchema = z.object({
  params: z.object({ taskId: z.coerce.number().int().positive() }),
  body: z.object({
    title: z.string().min(3, 'Tiêu đề công việc con tối thiểu 3 ký tự').max(255).trim(),
    description: z.string().max(10000).optional().nullable(),
    assignedTo: z.number().int().positive(),
    priority: z.nativeEnum(TaskPriority).default(TaskPriority.MEDIUM),
    startDate: z.coerce.date().optional(),
    deadline: z.coerce.date(),
    confirmBorrow: z.boolean().optional().default(false),
  }),
});

export const updateSubtaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    title: z.string().min(3).max(255).trim().optional(),
    description: z.string().max(10000).optional().nullable(),
    priority: z.nativeEnum(TaskPriority).optional(),
    assignedTo: z.number().int().positive().optional(),
    version: z.number().int().positive().optional(),
  }),
});

export const updateSubtaskProgressSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    progressPercent: z.number().int().min(0).max(100),
    status: z.enum([TaskStatus.IN_PROGRESS, TaskStatus.WAITING]).optional(),
    note: z.string().max(2000).optional(),
    version: z.number().int().positive().optional(),
  }),
});

export const submitSubtaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    submissionNote: z.string().min(2, 'Vui lòng nhập nội dung nộp kết quả.').max(5000),
    version: z.number().int().positive().optional(),
  }),
});

export const reviewSubtaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    comment: z.string().max(5000).optional(),
  }),
});

export const requestSubtaskRevisionSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    comment: z.string().min(3, 'Bắt buộc nhập nhận xét yêu cầu chỉnh sửa.').max(5000),
  }),
});
