import { z } from 'zod';

export const requestTaskExtensionSchema = z.object({
  params: z.object({ taskId: z.coerce.number().int().positive() }),
  body: z.object({
    requestedDeadline: z.coerce.date(),
    reason: z.string().min(5, 'Bắt buộc nêu rõ lý do xin gia hạn (tối thiểu 5 ký tự).').max(2000).trim(),
  }),
});

export const requestSubtaskExtensionSchema = z.object({
  params: z.object({ subtaskId: z.coerce.number().int().positive() }),
  body: z.object({
    requestedDeadline: z.coerce.date(),
    reason: z.string().min(5, 'Bắt buộc nêu rõ lý do xin gia hạn (tối thiểu 5 ký tự).').max(2000).trim(),
  }),
});

export const decideApprovalSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    reviewerComment: z.string().max(2000).optional(),
  }),
});

export const rejectApprovalSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    reviewerComment: z.string().min(3, 'Vui lòng nhập lý do từ chối gia hạn.').max(2000).trim(),
  }),
});
