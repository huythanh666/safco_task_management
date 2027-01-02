import { AssignmentType, TaskPriority, TaskStatus } from '@prisma/client';
import { z } from 'zod';

export const listTasksSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    status: z.nativeEnum(TaskStatus).optional(),
    priority: z.nativeEnum(TaskPriority).optional(),
    assignmentType: z.nativeEnum(AssignmentType).optional(),
    departmentId: z.coerce.number().int().positive().optional(),
    assigneeId: z.coerce.number().int().positive().optional(),
    deadlineState: z.enum(['DUE_TODAY', 'DUE_24H', 'DUE_3D', 'OVERDUE', 'AT_RISK']).optional(),
    fromDate: z.string().datetime().optional(),
    toDate: z.string().datetime().optional(),
    search: z.string().trim().optional(),
    sortBy: z.enum(['createdAt', 'currentDeadline', 'priority', 'progressPercent', 'updatedAt']).default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
});

export const createTaskSchema = z.object({
  body: z
    .object({
      title: z.string().min(3, 'Tiêu đề công việc tối thiểu 3 ký tự').max(255).trim(),
      description: z.string().max(20000).optional().nullable(),
      assignmentType: z.nativeEnum(AssignmentType),
      assignedDepartmentId: z.number().int().positive().optional().nullable(),
      mainAssigneeId: z.number().int().positive().optional().nullable(),
      collaboratorIds: z.array(z.number().int().positive()).optional().default([]),
      priority: z.nativeEnum(TaskPriority).default(TaskPriority.MEDIUM),
      startDate: z.coerce.date().optional(),
      deadline: z.coerce.date(),
      confirmBorrow: z.boolean().optional().default(false),
      recurrence: z
        .object({
          type: z.enum(['ONE_TIME', 'WEEKLY']).default('ONE_TIME'),
          weekdays: z.array(z.number().int().min(0).max(6)).optional().default([]),
          endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
        })
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (data.assignmentType === AssignmentType.DIRECT && !data.mainAssigneeId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['mainAssigneeId'],
          message: 'Giao việc trực tiếp bắt buộc chọn nhân viên thực hiện.',
        });
      }
      if (data.assignmentType === AssignmentType.DEPARTMENT && !data.assignedDepartmentId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['assignedDepartmentId'],
          message: 'Giao việc cấp phòng ban bắt buộc chọn phòng ban phụ trách.',
        });
      }
      const start = data.startDate ?? new Date();
      if (data.deadline.getTime() <= start.getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deadline'],
          message: 'Hạn hoàn thành phải lớn hơn ngày bắt đầu.',
        });
      }
    }),
});

export const updateTaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    title: z.string().min(3).max(255).trim().optional(),
    description: z.string().max(20000).optional().nullable(),
    priority: z.nativeEnum(TaskPriority).optional(),
    startDate: z.coerce.date().optional(),
    version: z.number().int().positive().optional(),
  }),
});

export const updateTaskProgressSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    progressPercent: z.number().int().min(0).max(100),
    status: z.enum([TaskStatus.IN_PROGRESS, TaskStatus.WAITING]).optional(),
    note: z.string().max(2000).optional(),
    version: z.number().int().positive().optional(),
  }),
});

export const submitTaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    submissionNote: z.string().min(2, 'Vui lòng nhập nội dung báo cáo hoàn thành.').max(5000),
    version: z.number().int().positive().optional(),
  }),
});

export const reviewTaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    comment: z.string().max(5000).optional(),
  }),
});

export const requestRevisionSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    comment: z.string().min(3, 'Bắt buộc nhập lý do yêu cầu chỉnh sửa.').max(5000),
  }),
});

export const cancelTaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    reason: z.string().min(3, 'Vui lòng nhập lý do hủy công việc.').max(2000),
  }),
});

export const declineTaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    reason: z.string().min(5, 'Vui lòng nhập lý do từ chối tối thiểu 5 ký tự.').max(2000),
    confirmEscalation: z.boolean().optional().default(false),
  }),
});

export const redispatchTaskSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z
    .object({
      note: z.string().max(1000).optional(),
    })
    .optional()
    .default({}),
});

export const updateRecurrenceSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    isActive: z.boolean().optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  }),
});

export const updateTaskTeamSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    leadUserId: z.number().int().positive('Vui lòng chọn Trưởng nhóm công việc'),
    collaboratorIds: z.array(z.number().int().positive()).default([]),
  }),
});

export const addChecklistItemSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    title: z.string().min(1, 'Vui lòng nhập nội dung đầu mục kiểm tra').max(300).trim(),
  }),
});

export const updateChecklistItemSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive(),
    itemId: z.string().min(1).max(64),
  }),
  body: z.object({
    isDone: z.boolean().optional(),
    title: z.string().min(1).max(300).trim().optional(),
  }),
});

export const kanbanMoveSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({
    targetStatus: z.nativeEnum(TaskStatus),
    note: z.string().max(1000).optional(),
  }),
});
