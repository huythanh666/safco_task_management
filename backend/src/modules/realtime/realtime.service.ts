import { RoleCode } from '@prisma/client';
import crypto from 'crypto';
import { Request, Response } from 'express';
import { prisma } from '../../config/prisma';
import { AuthUser } from '../../middlewares/auth';

export type RealtimeEventName =
  | 'connected'
  | 'comment:created'
  | 'comment:updated'
  | 'comment:deleted'
  | 'task:assigned'
  | 'task:accepted'
  | 'task:declined'
  | 'task:updated';

interface SseClient {
  id: string;
  userId: number;
  fullName: string;
  isExecutive: boolean;
  res: Response;
  heartbeatTimer: NodeJS.Timeout;
}

class RealtimeHubImpl {
  private clientsByUser = new Map<number, Set<SseClient>>();
  private allClients = new Set<SseClient>();

  addClient(user: AuthUser, req: Request, res: Response) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Content-Encoding', 'none');
    res.setHeader('X-Accel-Buffering', 'no');
    res.socket?.setKeepAlive?.(true, 15000);
    res.socket?.setNoDelay?.(true);
    res.flushHeaders?.();

    const id = crypto.randomUUID();
    const isExecutive =
      user.roles.includes(RoleCode.SUPER_ADMIN) || user.roles.includes(RoleCode.DIRECTOR);

    // Flush any proxy buffer immediately with a 2KB SSE comment + 2s retry + connected packet
    res.write(`:${' '.repeat(2048)}\n\n`);
    res.write('retry: 2000\n');
    this.writePacket(res, 'connected', {
      clientId: id,
      userId: user.id,
      connectedAt: new Date().toISOString(),
    });

    const heartbeatTimer = setInterval(() => {
      try {
        res.write(`event: ping\ndata: {"ts":${Date.now()}}\n\n`);
      } catch {
        this.removeClient(client);
      }
    }, 15000);

    const client: SseClient = {
      id,
      userId: user.id,
      fullName: user.fullName,
      isExecutive,
      res,
      heartbeatTimer,
    };

    this.allClients.add(client);
    let userSet = this.clientsByUser.get(user.id);
    if (!userSet) {
      userSet = new Set<SseClient>();
      this.clientsByUser.set(user.id, userSet);
    }
    userSet.add(client);

    req.on('close', () => {
      this.removeClient(client);
    });
    res.on('error', () => {
      this.removeClient(client);
    });
  }

  private removeClient(client: SseClient) {
    clearInterval(client.heartbeatTimer);
    this.allClients.delete(client);
    const userSet = this.clientsByUser.get(client.userId);
    if (userSet) {
      userSet.delete(client);
      if (userSet.size === 0) {
        this.clientsByUser.delete(client.userId);
      }
    }
  }

  private writePacket(res: Response, eventName: RealtimeEventName, data: Record<string, unknown>) {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  emitToUsers(
    userIds: number[],
    eventName: RealtimeEventName,
    payload: Record<string, unknown>,
    options?: { includeExecutives?: boolean }
  ) {
    const targetUserIds = new Set(userIds.filter((id) => Number.isFinite(id)));
    const includeExec = options?.includeExecutives ?? true;
    const deliveredClients = new Set<SseClient>();

    for (const uid of targetUserIds) {
      const clients = this.clientsByUser.get(uid);
      if (!clients) continue;
      for (const c of clients) {
        deliveredClients.add(c);
      }
    }

    if (includeExec) {
      for (const c of this.allClients) {
        if (c.isExecutive) {
          deliveredClients.add(c);
        }
      }
    }

    const enrichedPayload = {
      ...payload,
      event: eventName,
      emittedAt: new Date().toISOString(),
    };

    for (const client of deliveredClients) {
      try {
        this.writePacket(client.res, eventName, enrichedPayload);
      } catch {
        this.removeClient(client);
      }
    }
  }

  async resolveTaskAudience(taskId: number, extraUserIds: number[] = []): Promise<number[]> {
    const recipients = new Set<number>(extraUserIds);
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        select: {
          createdBy: true,
          mainAssigneeId: true,
          assignedDepartmentId: true,
          assignees: { select: { userId: true } },
        },
      });
      if (!task) return Array.from(recipients);

      recipients.add(task.createdBy);
      recipients.add(task.mainAssigneeId);
      for (const a of task.assignees) {
        recipients.add(a.userId);
      }

      if (task.assignedDepartmentId) {
        const dept = await prisma.department.findUnique({
          where: { id: task.assignedDepartmentId },
          select: {
            leadUserId: true,
            members: {
              where: { user: { deletedAt: null, status: 'ACTIVE', hierarchyLevel: 'S' } },
              select: { userId: true },
            },
          },
        });
        if (dept?.leadUserId) recipients.add(dept.leadUserId);
        for (const m of dept?.members ?? []) {
          recipients.add(m.userId);
        }
      }
    } catch {
      // Never block business flow on realtime audience lookup
    }
    return Array.from(recipients);
  }

  async emitTaskEvent(params: {
    taskId: number;
    event: RealtimeEventName;
    payload: Record<string, unknown>;
    extraUserIds?: number[];
    onlyUserIds?: number[];
    includeExecutives?: boolean;
  }) {
    try {
      if (this.allClients.size === 0) return;
      const recipients = params.onlyUserIds
        ? params.onlyUserIds
        : await this.resolveTaskAudience(params.taskId, params.extraUserIds ?? []);
      this.emitToUsers(
        recipients,
        params.event,
        {
          taskId: params.taskId,
          ...params.payload,
        },
        { includeExecutives: params.includeExecutives ?? true }
      );
    } catch {
      // Never fail primary API request if realtime broadcast fails
    }
  }

  getStats() {
    return {
      connectedClients: this.allClients.size,
      connectedUsers: this.clientsByUser.size,
    };
  }

  closeAll() {
    for (const client of Array.from(this.allClients)) {
      clearInterval(client.heartbeatTimer);
      try {
        client.res.end();
      } catch {
        // ignore
      }
      this.allClients.delete(client);
    }
    this.clientsByUser.clear();
  }
}

export const RealtimeHub = new RealtimeHubImpl();
