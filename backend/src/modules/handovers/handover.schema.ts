import { z } from 'zod';

export const HANDOVER_REASON_TYPES = [
  'LEAVE',
  'RESIGNED',
  'ABSENT',
  'OVERLOAD_REBALANCE',
  'OTHER',
] as const;

export type HandoverReasonType = (typeof HANDOVER_REASON_TYPES)[number];

export const HANDOVER_REASON_LABELS: Record<HandoverReasonType, string> = {
  LEAVE: 'Nghỉ phép',
  RESIGNED: 'Nghỉ việc / Bàn giao',
  ABSENT: 'Vắng mặt / Công tác',
  OVERLOAD_REBALANCE: 'Điều phối giảm tải (Quá tải)',
  OTHER: 'Lý do khác',
};

export const createHandoverSchema = z.object({
  body: z.object({
    fromUserId: z.number().int().positive('Vui lòng chọn nhân sự cần bàn giao'),
    toUserId: z.number().int().positive('Vui lòng chọn nhân sự tiếp nhận'),
    reasonType: z.enum(HANDOVER_REASON_TYPES),
    reasonNote: z.string().min(3, 'Vui lòng nhập ghi chú lý do chuyển giao (tối thiểu 3 ký tự)').max(2000),
    taskIds: z.array(z.number().int().positive()).optional(),
    subtaskIds: z.array(z.number().int().positive()).optional(),
    transferAll: z.boolean().optional().default(false),
  }),
});

export const pendingTasksParamSchema = z.object({
  params: z.object({
    userId: z.coerce.number().int().positive(),
  }),
});

export const workloadOverviewQuerySchema = z.object({
  query: z.object({
    departmentId: z.coerce.number().int().positive().optional(),
  }),
});
