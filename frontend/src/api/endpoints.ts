import {
  AuditLogItem,
  AuthUserProfile,
  DashboardReport,
  DeadlinesDashboard,
  DepartmentItem,
  EmployeeItem,
  HandoverPendingWorkResponse,
  HandoverReasonType,
  HandoverRecord,
  HolidayItem,
  MorningDigestPreviewResponse,
  NotificationItem,
  NotificationLogItem,
  PaginationMeta,
  PerformanceReport,
  ReminderScheduleConfig,
  SubtaskItem,
  SystemSettingItem,
  TaskApprovalItem,
  TaskChecklistItem,
  TaskCommentItem,
  TaskItem,
  TaskReminderItem,
  TaskStatus,
  WorkloadOverviewResponse,
  ZaloConfigInfo,
  ZaloEmployeeLinkRow,
} from '../types';
import { apiClient } from './client';

export const authApi = {
  login: async (email: string, password: string) => {
    const res = await apiClient.post('/auth/login', { email, password });
    return res.data.data as { accessToken: string; refreshToken: string; user: AuthUserProfile };
  },
  me: async () => {
    const res = await apiClient.get('/auth/me');
    return res.data.data as AuthUserProfile;
  },
  logout: async (refreshToken?: string | null) => {
    await apiClient.post('/auth/logout', { refreshToken });
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await apiClient.patch('/auth/change-password', { currentPassword, newPassword });
    return res.data.data;
  },
  forgotPasswordRequest: async (email: string) => {
    const res = await apiClient.post('/auth/forgot-password/request', { email });
    return res.data.data as {
      message: string;
      zaloDisplayName: string | null;
      expiresInMinutes: number;
      deliveryStatus: string;
    };
  },
  forgotPasswordVerify: async (payload: { email: string; otp: string; newPassword: string }) => {
    const res = await apiClient.post('/auth/forgot-password/verify', payload);
    return res.data.data as { message: string };
  },
};

export const usersApi = {
  list: async (params?: Record<string, unknown>) => {
    const res = await apiClient.get('/users', { params });
    return { items: res.data.data as EmployeeItem[], pagination: res.data.pagination as PaginationMeta };
  },
  create: async (payload: Record<string, unknown>) => {
    const res = await apiClient.post('/users', payload);
    return res.data.data as EmployeeItem;
  },
  update: async (id: number, payload: Record<string, unknown>) => {
    const res = await apiClient.patch(`/users/${id}`, payload);
    return res.data.data as EmployeeItem;
  },
  updateProfile: async (payload: { fullName?: string; phone?: string | null }) => {
    const res = await apiClient.patch('/users/me/profile', payload);
    return res.data.data as EmployeeItem;
  },
  remove: async (id: number) => {
    await apiClient.delete(`/users/${id}`);
  },
  resetPassword: async (id: number, payload?: { newPassword?: string; notifyZalo?: boolean }) => {
    const res = await apiClient.post(`/users/${id}/reset-password`, payload ?? {});
    return res.data.data as {
      userId: number;
      employeeCode: string;
      fullName: string;
      email: string;
      tempPassword: string;
      zaloNotified: boolean;
    };
  },
};

export const departmentsApi = {
  list: async () => {
    const res = await apiClient.get('/departments');
    return res.data.data as DepartmentItem[];
  },
  getById: async (id: number) => {
    const res = await apiClient.get(`/departments/${id}`);
    return res.data.data as DepartmentItem;
  },
  create: async (payload: Record<string, unknown>) => {
    const res = await apiClient.post('/departments', payload);
    return res.data.data as DepartmentItem;
  },
  update: async (id: number, payload: Record<string, unknown>) => {
    const res = await apiClient.patch(`/departments/${id}`, payload);
    return res.data.data as DepartmentItem;
  },
  addMember: async (deptId: number, userId: number, isPrimary = false) => {
    const res = await apiClient.post(`/departments/${deptId}/members`, { userId, isPrimary });
    return res.data.data as DepartmentItem;
  },
  removeMember: async (deptId: number, userId: number) => {
    const res = await apiClient.delete(`/departments/${deptId}/members/${userId}`);
    return res.data.data as DepartmentItem;
  },
};

export const tasksApi = {
  list: async (params?: Record<string, unknown>) => {
    const res = await apiClient.get('/tasks', { params });
    return { items: res.data.data as TaskItem[], pagination: res.data.pagination as PaginationMeta };
  },
  getById: async (id: number) => {
    const res = await apiClient.get(`/tasks/${id}`);
    return res.data.data as TaskItem;
  },
  create: async (payload: Record<string, unknown>) => {
    const res = await apiClient.post('/tasks', payload);
    return res.data.data as TaskItem;
  },
  update: async (id: number, payload: Record<string, unknown>) => {
    const res = await apiClient.patch(`/tasks/${id}`, payload);
    return res.data.data as TaskItem;
  },
  accept: async (id: number) => {
    const res = await apiClient.post(`/tasks/${id}/accept`);
    return res.data.data as TaskItem;
  },
  decline: async (id: number, reason: string, confirmEscalation = false) => {
    const res = await apiClient.post(`/tasks/${id}/decline`, { reason, confirmEscalation });
    return res.data.data as TaskItem;
  },
  redispatch: async (id: number, note?: string) => {
    const res = await apiClient.post(`/tasks/${id}/redispatch`, note ? { note } : {});
    return res.data.data as TaskItem;
  },
  updateProgress: async (id: number, payload: { progressPercent: number; status?: 'IN_PROGRESS' | 'WAITING'; note?: string; version?: number }) => {
    const res = await apiClient.patch(`/tasks/${id}/progress`, payload);
    return res.data.data as TaskItem;
  },
  submit: async (id: number, payload: { submissionNote: string; version?: number }) => {
    const res = await apiClient.post(`/tasks/${id}/submit`, payload);
    return res.data.data as TaskItem;
  },
  approve: async (id: number, comment?: string) => {
    const res = await apiClient.post(`/tasks/${id}/approve`, { comment });
    return res.data.data as TaskItem;
  },
  requestRevision: async (id: number, comment: string) => {
    const res = await apiClient.post(`/tasks/${id}/request-revision`, { comment });
    return res.data.data as TaskItem;
  },
  cancel: async (id: number, reason: string) => {
    const res = await apiClient.post(`/tasks/${id}/cancel`, { reason });
    return res.data.data as TaskItem;
  },
  updateRecurrence: async (id: number, payload: { isActive?: boolean; weekdays?: number[]; endDate?: string | null }) => {
    const res = await apiClient.patch(`/tasks/${id}/recurrence`, payload);
    return res.data.data;
  },
  triggerRecurrence: async (id: number) => {
    const res = await apiClient.post(`/tasks/${id}/recurrence/trigger`);
    return res.data.data as TaskItem;
  },
  updateTeam: async (id: number, payload: { leadUserId: number; collaboratorIds: number[] }) => {
    const res = await apiClient.patch(`/tasks/${id}/team`, payload);
    return res.data.data as TaskItem;
  },
  kanbanMove: async (id: number, targetStatus: TaskStatus, note?: string) => {
    const res = await apiClient.patch(`/tasks/${id}/kanban-move`, { targetStatus, note });
    return res.data.data as TaskItem;
  },
  addChecklistItem: async (id: number, title: string) => {
    const res = await apiClient.post(`/tasks/${id}/checklist`, { title });
    return res.data.data as TaskChecklistItem[];
  },
  updateChecklistItem: async (id: number, itemId: string, patch: { isDone?: boolean; title?: string }) => {
    const res = await apiClient.patch(`/tasks/${id}/checklist/${itemId}`, patch);
    return res.data.data as TaskChecklistItem[];
  },
  deleteChecklistItem: async (id: number, itemId: string) => {
    const res = await apiClient.delete(`/tasks/${id}/checklist/${itemId}`);
    return res.data.data as TaskChecklistItem[];
  },
  calendar: async (params?: { fromDate?: string; toDate?: string }) => {
    const res = await apiClient.get('/tasks/calendar', { params });
    return res.data.data as TaskItem[];
  },
  kanban: async (departmentId?: number) => {
    const res = await apiClient.get('/tasks/kanban', { params: departmentId ? { departmentId } : undefined });
    return res.data.data as Record<TaskStatus, TaskItem[]>;
  },
};

export const subtasksApi = {
  listByTask: async (taskId: number) => {
    const res = await apiClient.get(`/tasks/${taskId}/subtasks`);
    return res.data.data as SubtaskItem[];
  },
  create: async (taskId: number, payload: Record<string, unknown>) => {
    const res = await apiClient.post(`/tasks/${taskId}/subtasks`, payload);
    return res.data.data as SubtaskItem;
  },
  accept: async (id: number) => {
    const res = await apiClient.post(`/subtasks/${id}/accept`);
    return res.data.data as SubtaskItem;
  },
  updateProgress: async (id: number, payload: { progressPercent: number; status?: 'IN_PROGRESS' | 'WAITING'; note?: string }) => {
    const res = await apiClient.patch(`/subtasks/${id}/progress`, payload);
    return res.data.data as SubtaskItem;
  },
  submit: async (id: number, submissionNote: string) => {
    const res = await apiClient.post(`/subtasks/${id}/submit`, { submissionNote });
    return res.data.data as SubtaskItem;
  },
  approve: async (id: number, comment?: string) => {
    const res = await apiClient.post(`/subtasks/${id}/approve`, { comment });
    return res.data.data as SubtaskItem;
  },
  requestRevision: async (id: number, comment: string) => {
    const res = await apiClient.post(`/subtasks/${id}/request-revision`, { comment });
    return res.data.data as SubtaskItem;
  },
};

export const commentsApi = {
  listByTask: async (taskId: number) => {
    const res = await apiClient.get(`/tasks/${taskId}/comments`);
    return res.data.data as TaskCommentItem[];
  },
  create: async (taskId: number, payload: { content: string; parentCommentId?: number | null; subtaskId?: number | null; mentionedUserIds?: number[] }) => {
    const res = await apiClient.post(`/tasks/${taskId}/comments`, payload);
    return res.data.data as TaskCommentItem;
  },
  remove: async (id: number) => {
    await apiClient.delete(`/comments/${id}`);
  },
};

export const filesApi = {
  listByTask: async (taskId: number, subtaskId?: number) => {
    const res = await apiClient.get(`/tasks/${taskId}/files`, {
      params: subtaskId ? { subtaskId } : undefined,
    });
    return res.data.data;
  },
  upload: async (
    taskId: number,
    files: File[],
    options: { fileCategory: string; subtaskId?: number | null; commentId?: number | null }
  ) => {
    const formData = new FormData();
    formData.append('fileCategory', options.fileCategory);
    if (options.subtaskId) formData.append('subtaskId', String(options.subtaskId));
    if (options.commentId) formData.append('commentId', String(options.commentId));
    for (const f of files) {
      formData.append('files', f);
    }
    const res = await apiClient.post(`/tasks/${taskId}/files`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data.data;
  },
  download: async (fileId: number, fileName: string) => {
    const res = await apiClient.get(`/files/${fileId}/download`, {
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
  fetchBlob: async (fileId: number, fallbackMime?: string) => {
    const res = await apiClient.get(`/files/${fileId}/download`, {
      responseType: 'blob',
    });
    const rawMime = res.headers['content-type'];
    const mime = typeof rawMime === 'string' && rawMime ? rawMime : fallbackMime || 'application/octet-stream';
    return new Blob([res.data], { type: mime });
  },
  remove: async (fileId: number) => {
    await apiClient.delete(`/files/${fileId}`);
  },
  review: async (fileId: number, payload: { decision: 'APPROVE' | 'REJECT'; note?: string }) => {
    const res = await apiClient.post(`/files/${fileId}/review`, payload);
    return res.data.data;
  },
};

export const approvalsApi = {
  list: async (params?: { status?: string; scope?: string }) => {
    const res = await apiClient.get('/approvals', { params });
    return res.data.data as TaskApprovalItem[];
  },
  requestTaskExtension: async (taskId: number, payload: { requestedDeadline: string; reason: string }) => {
    const res = await apiClient.post(`/tasks/${taskId}/deadline-extensions`, payload);
    return res.data.data;
  },
  requestSubtaskExtension: async (subtaskId: number, payload: { requestedDeadline: string; reason: string }) => {
    const res = await apiClient.post(`/subtasks/${subtaskId}/deadline-extensions`, payload);
    return res.data.data;
  },
  approve: async (id: number, reviewerComment?: string) => {
    const res = await apiClient.post(`/approvals/${id}/approve`, { reviewerComment });
    return res.data.data;
  },
  reject: async (id: number, reviewerComment: string) => {
    const res = await apiClient.post(`/approvals/${id}/reject`, { reviewerComment });
    return res.data.data;
  },
};

export const deadlinesApi = {
  dashboard: async () => {
    const res = await apiClient.get('/deadlines/dashboard');
    return res.data.data as DeadlinesDashboard;
  },
  listHolidays: async () => {
    const res = await apiClient.get('/settings/holidays');
    return res.data.data as HolidayItem[];
  },
  createHoliday: async (payload: { holidayDate: string; name: string; isRecurring: boolean }) => {
    const res = await apiClient.post('/settings/holidays', payload);
    return res.data.data as HolidayItem;
  },
  deleteHoliday: async (id: number) => {
    await apiClient.delete(`/settings/holidays/${id}`);
  },
  listTaskReminders: async (taskId: number) => {
    const res = await apiClient.get(`/tasks/${taskId}/reminders`);
    return res.data.data as TaskReminderItem[];
  },
  getReminderSchedule: async () => {
    const res = await apiClient.get('/settings/reminders');
    return res.data.data as ReminderScheduleConfig;
  },
  updateReminderSchedule: async (payload: ReminderScheduleConfig) => {
    const res = await apiClient.put('/settings/reminders', payload);
    return res.data.data as ReminderScheduleConfig;
  },
};

export const notificationsApi = {
  list: async (params?: { page?: number; limit?: number; unreadOnly?: boolean }) => {
    const res = await apiClient.get('/notifications', { params });
    return {
      items: res.data.data as NotificationItem[],
      unreadCount: res.data.unreadCount as number,
      pagination: res.data.pagination as PaginationMeta,
    };
  },
  markRead: async (id: number) => {
    await apiClient.patch(`/notifications/${id}/read`);
  },
  markAllRead: async () => {
    await apiClient.patch('/notifications/read-all');
  },
};

export const reportsApi = {
  dashboard: async () => {
    const res = await apiClient.get('/reports/dashboard');
    return res.data.data as DashboardReport;
  },
  performance: async (params?: Record<string, unknown>) => {
    const res = await apiClient.get('/reports/performance', { params });
    return res.data.data as PerformanceReport;
  },
};

export const settingsApi = {
  list: async () => {
    const res = await apiClient.get('/settings');
    return res.data.data as SystemSettingItem[];
  },
  upsert: async (payload: { settingKey: string; settingValue: unknown; category: string; description?: string }) => {
    const res = await apiClient.put('/settings', payload);
    return res.data.data as SystemSettingItem;
  },
};

export const auditApi = {
  list: async (params?: Record<string, unknown>) => {
    const res = await apiClient.get('/audit-logs', { params });
    return { items: res.data.data as AuditLogItem[], pagination: res.data.pagination as PaginationMeta };
  },
  loginHistory: async (params?: {
    page?: number;
    limit?: number;
    action?: string;
    userId?: number;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }) => {
    const res = await apiClient.get('/audit-logs/login-history', { params });
    return res.data.data as {
      summary: {
        loginsToday: number;
        failedToday: number;
        loginsLast7Days: number;
        uniqueUsersToday: number;
        activeSessionsCount: number;
      };
      items: Array<{
        id: number;
        action: string;
        ipAddress: string | null;
        userAgent: string | null;
        metadataJson: Record<string, unknown> | null;
        createdAt: string;
        actor: {
          id: number;
          employeeCode: string;
          fullName: string;
          jobTitle: string | null;
          hierarchyLevel: 'SSS' | 'SS' | 'S' | 'STAFF';
          email: string;
          lastLoginAt: string | null;
        } | null;
      }>;
      pagination: PaginationMeta;
    };
  },
  activeSessions: async () => {
    const res = await apiClient.get('/audit-logs/sessions');
    return res.data.data as Array<{
      id: number;
      userId: number;
      ipAddress: string | null;
      userAgent: string | null;
      createdAt: string;
      expiresAt: string;
      user: {
        id: number;
        employeeCode: string;
        fullName: string;
        jobTitle: string | null;
        hierarchyLevel: 'SSS' | 'SS' | 'S' | 'STAFF';
        email: string;
        lastLoginAt: string | null;
      };
    }>;
  },
  revokeSession: async (sessionId: number) => {
    const res = await apiClient.post(`/audit-logs/sessions/${sessionId}/revoke`);
    return res.data.data;
  },
};

export const zaloApi = {
  getConfig: async () => {
    const res = await apiClient.get('/zalo/config');
    return res.data.data as ZaloConfigInfo;
  },
  updateConfig: async (payload: Record<string, unknown>) => {
    const res = await apiClient.put('/zalo/config', payload);
    return res.data.data as ZaloConfigInfo;
  },
  verifyBot: async () => {
    const res = await apiClient.post('/zalo/verify');
    return res.data.data as {
      bot: { id: string; accountName: string; displayName: string; accountType?: string; canJoinGroups?: boolean };
      config: ZaloConfigInfo;
    };
  },
  registerWebhook: async (url: string, secretToken: string) => {
    const res = await apiClient.post('/zalo/webhook/register', { url, secretToken });
    return res.data.data;
  },
  deleteWebhook: async () => {
    const res = await apiClient.delete('/zalo/webhook');
    return res.data.data;
  },
  pollUpdates: async () => {
    const res = await apiClient.post('/zalo/poll-updates');
    return res.data.data as {
      hasUpdate: boolean;
      message?: string;
      chatId?: string | null;
      displayName?: string | null;
      text?: string;
      actionTaken?: string;
    };
  },
  listEmployees: async () => {
    const res = await apiClient.get('/zalo/employees');
    return res.data.data as ZaloEmployeeLinkRow[];
  },
  linkEmployee: async (userId: number, payload: { zaloUserId: string; zaloDisplayName?: string; isFollowingOa: boolean }) => {
    const res = await apiClient.post(`/zalo/employees/${userId}/link`, payload);
    return res.data.data;
  },
  unlinkEmployee: async (userId: number) => {
    await apiClient.delete(`/zalo/employees/${userId}/link`);
  },
  testSend: async (payload: { userId?: number; chatId?: string; message: string }) => {
    const res = await apiClient.post('/zalo/test-send', payload);
    return res.data.data as NotificationLogItem;
  },
  listLogs: async (params?: { page?: number; limit?: number; channel?: string; status?: string }) => {
    const res = await apiClient.get('/zalo/logs', { params });
    return { items: res.data.data as NotificationLogItem[], pagination: res.data.pagination as PaginationMeta };
  },
  previewMorningDigest: async () => {
    const res = await apiClient.get('/zalo/morning-digest/preview');
    return res.data.data as MorningDigestPreviewResponse;
  },
  updateMorningDigestConfig: async (payload: { enabled?: boolean; sendHourVn?: number }) => {
    const res = await apiClient.put('/zalo/morning-digest/config', payload);
    return res.data.data;
  },
  triggerMorningDigest: async () => {
    const res = await apiClient.post('/zalo/morning-digest/trigger');
    return res.data.data as {
      skipped: boolean;
      dateVn?: string;
      totalRecipients?: number;
      sentCount?: number;
    };
  },
};

export const handoversApi = {
  workloadOverview: async (departmentId?: number) => {
    const res = await apiClient.get('/workload/overview', {
      params: departmentId ? { departmentId } : undefined,
    });
    return res.data.data as WorkloadOverviewResponse;
  },
  getPendingWork: async (userId: number) => {
    const res = await apiClient.get(`/handovers/pending/${userId}`);
    return res.data.data as HandoverPendingWorkResponse;
  },
  create: async (payload: {
    fromUserId: number;
    toUserId: number;
    reasonType: HandoverReasonType;
    reasonNote: string;
    taskIds?: number[];
    subtaskIds?: number[];
    transferAll?: boolean;
  }) => {
    const res = await apiClient.post('/handovers', payload);
    return res.data.data as {
      record: HandoverRecord;
      overloadWarning?: { isOverloaded: boolean; totalIncomplete: number; message?: string };
    };
  },
  listHistory: async (params?: {
    fromUserId?: number;
    toUserId?: number;
    reasonType?: string;
    search?: string;
  }) => {
    const res = await apiClient.get('/handovers/history', { params });
    return res.data.data as HandoverRecord[];
  },
};
