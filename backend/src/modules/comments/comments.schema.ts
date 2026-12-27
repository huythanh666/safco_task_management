import { z } from 'zod';

export const createCommentSchema = z.object({
  params: z.object({ taskId: z.coerce.number().int().positive() }),
  body: z.object({
    subtaskId: z.number().int().positive().optional().nullable(),
    parentCommentId: z.number().int().positive().optional().nullable(),
    content: z.string().min(1, 'Nội dung bình luận không được để trống.').max(5000).trim(),
    mentionedUserIds: z.array(z.number().int().positive()).optional().default([]),
  }),
});

export const updateCommentSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    content: z.string().min(1).max(5000).trim(),
  }),
});
