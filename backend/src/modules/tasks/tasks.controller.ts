import { AssignmentType, TaskPriority, TaskStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { TaskChecklistService } from './checklist.service';
import { TasksService } from './tasks.service';

export class TasksController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 20;
      const { items, total } = await TasksService.list(req.user!, {
        page,
        limit,
        status: req.query.status as TaskStatus | undefined,
        priority: req.query.priority as TaskPriority | undefined,
        assignmentType: req.query.assignmentType as AssignmentType | undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        assigneeId: req.query.assigneeId ? Number(req.query.assigneeId) : undefined,
        deadlineState: req.query.deadlineState as
          | 'DUE_TODAY'
          | 'DUE_24H'
          | 'DUE_3D'
          | 'OVERDUE'
          | 'AT_RISK'
          | undefined,
        fromDate: req.query.fromDate ? String(req.query.fromDate) : undefined,
        toDate: req.query.toDate ? String(req.query.toDate) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
        sortBy: (req.query.sortBy as 'createdAt' | 'currentDeadline' | 'priority' | 'progressPercent' | 'updatedAt') || 'createdAt',
        sortOrder: (req.query.sortOrder as 'asc' | 'desc') || 'desc',
      });
      return sendPaginated(res, items, { page, limit, total });
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.getById(req.user!, Number(req.params.id));
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.create(req.user!, req.body, res.locals.requestId);
      return sendSuccess(res, task, 201);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.update(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async accept(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.accept(req.user!, Number(req.params.id));
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async decline(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.decline(
        req.user!,
        Number(req.params.id),
        req.body.reason,
        Boolean(req.body.confirmEscalation)
      );
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async redispatch(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.redispatch(req.user!, Number(req.params.id), req.body?.note);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async updateProgress(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.updateProgress(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async submit(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.submit(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.approve(req.user!, Number(req.params.id), req.body?.comment);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async requestRevision(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.requestRevision(req.user!, Number(req.params.id), req.body.comment);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.cancel(req.user!, Number(req.params.id), req.body.reason);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async updateRecurrence(req: Request, res: Response, next: NextFunction) {
    try {
      const rule = await TasksService.updateRecurrence(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, rule);
    } catch (err) {
      next(err);
    }
  }

  static async triggerRecurrence(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.triggerRecurrenceNow(req.user!, Number(req.params.id));
      return sendSuccess(res, task, 201);
    } catch (err) {
      next(err);
    }
  }

  static async updateTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const task = await TasksService.updateTeam(req.user!, Number(req.params.id), req.body);
      return sendSuccess(res, task);
    } catch (err) {
      next(err);
    }
  }

  static async history(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await TasksService.getHistory(req.user!, Number(req.params.id));
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async calendar(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await TasksService.getCalendar(
        req.user!,
        req.query.fromDate ? String(req.query.fromDate) : undefined,
        req.query.toDate ? String(req.query.toDate) : undefined
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async kanban(req: Request, res: Response, next: NextFunction) {
    try {
      const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
      const data = await TasksService.getKanban(req.user!, departmentId);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async kanbanMove(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await TasksService.kanbanMove(
        req.user!,
        Number(req.params.id),
        req.body.targetStatus,
        req.body.note
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }

  static async addChecklistItem(req: Request, res: Response, next: NextFunction) {
    try {
      const items = await TaskChecklistService.addItem(req.user!, Number(req.params.id), req.body.title);
      return sendSuccess(res, items, 201);
    } catch (err) {
      next(err);
    }
  }

  static async updateChecklistItem(req: Request, res: Response, next: NextFunction) {
    try {
      const items = await TaskChecklistService.updateItem(
        req.user!,
        Number(req.params.id),
        String(req.params.itemId),
        req.body
      );
      return sendSuccess(res, items);
    } catch (err) {
      next(err);
    }
  }

  static async deleteChecklistItem(req: Request, res: Response, next: NextFunction) {
    try {
      const items = await TaskChecklistService.deleteItem(req.user!, Number(req.params.id), String(req.params.itemId));
      return sendSuccess(res, items);
    } catch (err) {
      next(err);
    }
  }
}
