export type RoleCode = 'SUPER_ADMIN' | 'DIRECTOR' | 'DEPARTMENT_LEAD' | 'EMPLOYEE';
export type HierarchyLevel = 'SSS' | 'SS' | 'S' | 'STAFF';
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'LOCKED';
export type AssignmentType = 'DIRECT' | 'DEPARTMENT';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TaskStatus =
  | 'NEW'
  | 'PENDING_ACCEPTANCE'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'WAITING'
  | 'SUBMITTED'
  | 'REVISION_REQUIRED'
  | 'COMPLETED'
  | 'CANCELLED';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ApprovalType = 'COMPLETION' | 'DEADLINE_EXTENSION' | 'SUBTASK_DEADLINE_EXCEPTION';

export interface UserMini {
  id: number;
  employeeCode?: string;
  fullName: string;
  jobTitle?: string | null;
  hierarchyLevel?: HierarchyLevel;
  email?: string;
  avatarUrl?: string | null;
}

export interface DepartmentMini {
  id: number;
  code: string;
  name: string;
  isPrimary?: boolean;
  leadUser?: UserMini | null;
}

export interface AuthUserProfile {
  id: number;
  employeeCode: string;
  fullName: string;
  jobTitle: string | null;
  hierarchyLevel: HierarchyLevel;
  email: string;
  phone: string | null;
  mustChangePassword?: boolean;
  avatarUrl: string | null;
  status: UserStatus;
  roles: RoleCode[];
  permissions: string[];
  departments: DepartmentMini[];
  ledDepartments: DepartmentMini[];
}

export interface EmployeeItem {
  id: number;
  employeeCode: string;
  fullName: string;
  jobTitle: string | null;
  hierarchyLevel: HierarchyLevel;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  roles: RoleCode[];
  departments: DepartmentMini[];
  ledDepartments: DepartmentMini[];
}

export interface BorrowConfirmDetails {
  employee: {
    id: number;
    employeeCode: string;
    fullName: string;
    jobTitle: string | null;
  };
  targetDepartment: { id: number; name: string } | null;
  targetManagers: Array<{
    id: number;
    fullName: string;
    jobTitle: string | null;
    departmentId: number;
    departmentName: string;
  }>;
}

export interface ViewerDeclineStats {
  recentDeclineCount: number;
  windowDays: number;
  threshold: number;
  willEscalateOnNextDecline: boolean;
}

export interface DeclineEscalationWarningDetails {
  previousDeclineCount: number;
  nextDeclineCount: number;
  windowDays: number;
  threshold: number;
  creatorName: string;
  ceoUsers: Array<{
    id: number;
    fullName: string;
    employeeCode: string;
    jobTitle: string | null;
  }>;
  recentDeclines: Array<{
    taskId: number;
    taskCode: string;
    taskTitle: string;
    note: string | null;
    createdAt: string;
  }>;
}

export interface DepartmentItem {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  parentDepartment: DepartmentMini | null;
  leadUser: UserMini | null;
  memberCount: number;
  taskCount: number;
  createdAt: string;
  members?: Array<EmployeeItem & { isPrimary: boolean; joinedAt: string }>;
}

export interface SubtaskItem {
  id: number;
  parentTaskId: number;
  subtaskCode: string;
  title: string;
  description: string | null;
  assignedTo: number;
  assignedBy: number;
  reviewerId: number;
  priority: TaskPriority;
  startDate: string;
  originalDeadline: string;
  currentDeadline: string;
  status: TaskStatus;
  progressPercent: number;
  submissionNote: string | null;
  reviewComment: string | null;
  isBorrowed?: boolean;
  borrowedFromDeptId?: number | null;
  version: number;
  acceptedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  isOverdue: boolean;
  deadlineState: string;
  isAtRisk: boolean;
  assignee: UserMini;
  reviewer: UserMini;
  _count?: { files: number; comments?: number };
}

export interface FileReviewMetadata {
  fileId: number;
  taskId: number;
  status: 'PENDING_LEAD_APPROVAL' | 'APPROVED' | 'REJECTED';
  reviewedBy?: number | null;
  reviewerName?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
}

export interface TaskFileItem {
  id: number;
  taskId: number;
  subtaskId: number | null;
  fileName: string;
  fileUrl: string;
  fileSize: string;
  mimeType: string;
  fileCategory: string;
  createdAt: string;
  uploader: UserMini;
  review?: FileReviewMetadata | null;
}

export interface TaskApprovalItem {
  id: number;
  taskId: number;
  subtaskId: number | null;
  approvalType: ApprovalType;
  status: ApprovalStatus;
  previousDeadline: string | null;
  requestedDeadline: string | null;
  reason: string | null;
  reviewerComment: string | null;
  escalatedParentApprovalId: number | null;
  decidedAt: string | null;
  createdAt: string;
  requester: UserMini;
  reviewer: UserMini;
  task?: { id: number; taskCode: string; title: string; currentDeadline: string; status: TaskStatus };
  subtask?: { id: number; subtaskCode: string; title: string; currentDeadline: string; status: TaskStatus } | null;
}

export interface TaskHistoryItem {
  id: number;
  taskId: number;
  subtaskId: number | null;
  actionType: string;
  fieldName: string | null;
  oldValue: unknown;
  newValue: unknown;
  note: string | null;
  createdAt: string;
  actor: UserMini | null;
}

export interface TaskCommentItem {
  id: number;
  taskId: number;
  subtaskId: number | null;
  parentCommentId: number | null;
  content: string;
  isEdited: boolean;
  createdAt: string;
  author: UserMini;
  attachments?: TaskFileItem[];
  replies?: TaskCommentItem[];
}

export interface TaskRecurrenceRule {
  taskId: number;
  type: 'ONE_TIME' | 'WEEKLY';
  weekdays: number[];
  startTimeVn: string;
  durationMinutes: number;
  endDate: string | null;
  isActive: boolean;
  nextRunAt: string | null;
  lastGeneratedAt: string | null;
  generatedCount: number;
  templateTaskId?: number | null;
}

export interface TaskChecklistItem {
  id: string;
  title: string;
  isDone: boolean;
  createdBy: number;
  createdByName: string;
  createdAt: string;
  completedBy?: number | null;
  completedByName?: string | null;
  completedAt?: string | null;
}

export interface TaskItem {
  id: number;
  taskCode: string;
  title: string;
  description: string | null;
  assignmentType: AssignmentType;
  createdBy: number;
  assignedDepartmentId: number | null;
  mainAssigneeId: number;
  priority: TaskPriority;
  startDate: string;
  originalDeadline: string;
  currentDeadline: string;
  status: TaskStatus;
  progressPercent: number;
  submissionNote: string | null;
  version: number;
  acceptedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  isOverdue: boolean;
  deadlineState: string;
  isAtRisk: boolean;
  recurrence?: TaskRecurrenceRule | null;
  viewerDeclineStats?: ViewerDeclineStats;
  assigneeDeclineCount30d?: number;
  creator: UserMini;
  mainAssignee: UserMini;
  assignedDepartment: DepartmentMini | null;
  assignees: Array<{ id: number; userId: number; assigneeRole: string; user: UserMini }>;
  _count?: { subtasks: number; files: number; comments: number };
  subtasks?: SubtaskItem[];
  files?: TaskFileItem[];
  checklist?: TaskChecklistItem[];
  approvals?: TaskApprovalItem[];
  history?: TaskHistoryItem[];
}

export interface NotificationItem {
  id: number;
  userId: number;
  taskId: number | null;
  subtaskId: number | null;
  type: string;
  title: string;
  body: string;
  linkUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DashboardReport {
  roleView: 'DIRECTOR' | 'DEPARTMENT_LEAD' | 'EMPLOYEE';
  kpis: {
    totalTasks: number;
    newTasks: number;
    inProgressTasks: number;
    completedTasks: number;
    overdueTasks: number;
    awaitingApproval: number;
    revisionRequired: number;
    dueToday: number;
    dueSoon: number;
    atRiskTasks: number;
    pendingExtensionApprovals: number;
  };
  departmentPerformance: Array<{
    departmentId: number;
    code: string;
    name: string;
    total: number;
    completed: number;
    overdue: number;
    completionRate: number;
    avgProgress: number;
  }>;
  leadSummary: {
    totalSubtasks: number;
    completedSubtasks: number;
    overdueSubtasks: number;
    pendingSubtaskSubmissions: number;
    employeesWithOverdueSubtasks: Array<{ userId: number; fullName: string; overdueCount: number }>;
  } | null;
}

export interface PerformanceReport {
  summary: {
    totalTasks: number;
    completedTasks: number;
    onTimeCompletionRate: number;
    overdueCompletionRate: number;
    avgCompletionHours: number;
    totalExtensions: number;
    approvedExtensions: number;
    externalDependencyWaitingCount: number;
    totalDeclines?: number;
  };
  byEmployee: Array<{
    userId: number;
    employeeCode: string;
    fullName: string;
    total: number;
    completed: number;
    onTime: number;
    overdue: number;
    extensions: number;
    declines?: number;
  }>;
  byDepartment: Array<{
    departmentId: number;
    code: string;
    name: string;
    total: number;
    completed: number;
    onTime: number;
    overdue: number;
    extensions: number;
    declines?: number;
  }>;
}

export interface MorningDigestPreviewResponse {
  state: {
    enabled: boolean;
    sendHourVn: number;
    lastSentDateVn: string | null;
    lastSentAt: string | null;
    lastSentCount: number;
  };
  isoDate: string;
  displayDate: string;
  ceoSummaryPreview: string;
  stats: {
    totalActiveTasks: number;
    dueTodayCount: number;
    overdueCount: number;
    awaitingApprovalCount: number;
    overloadedEmployeesCount: number;
    linkedRecipientCount: number;
  };
}

export interface DeadlinesDashboard {
  summary: {
    dueToday: number;
    dueWithin24h: number;
    dueWithin3Days: number;
    overdue: number;
    awaitingAcceptance: number;
    awaitingApproval: number;
    atRisk: number;
  };
  dueToday: TaskItem[];
  dueWithin24h: TaskItem[];
  dueWithin3Days: TaskItem[];
  overdue: TaskItem[];
  awaitingAcceptance: TaskItem[];
  awaitingApproval: TaskItem[];
  atRisk: TaskItem[];
}

export interface HolidayItem {
  id: number;
  holidayDate: string;
  name: string;
  isRecurring: boolean;
}

export interface TaskReminderItem {
  id: number;
  taskId: number;
  subtaskId: number | null;
  reminderType: string;
  scheduledAt: string;
  status: 'SCHEDULED' | 'SENT' | 'CANCELLED' | 'FAILED';
  sentAt: string | null;
  cancelledAt: string | null;
  retryCount: number;
  targetUser: UserMini;
  subtask?: { id: number; subtaskCode: string; title: string } | null;
}

export interface ReminderScheduleConfig {
  assignedImmediate: boolean;
  unacceptedWorkingHours: number;
  beforeDeadlineHours: number[];
  atDeadline: boolean;
  overdueDays: number[];
}

export interface ZaloConfigInfo {
  id: number;
  botId: string;
  botName: string;
  botAccountName: string;
  inviteUrl: string;
  providerMode: 'MOCK' | 'LIVE';
  isActive: boolean;
  hasBotToken: boolean;
  hasWebhookSecret: boolean;
  webhookUrl?: string | null;
  pollerStatus?: {
    isRunning: boolean;
    lastPollAt: string | null;
    lastError: string | null;
    processedCount: number;
  };
  lastSyncedAt: string | null;
  linkedEmployeeCount: number;
}

export interface ZaloEmployeeLinkRow {
  userId: number;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  zaloLink: {
    id: number;
    zaloUserId: string;
    zaloDisplayName: string | null;
    isFollowingOa: boolean;
    lastUserInteractionAt: string | null;
    linkedAt: string;
  } | null;
}

export interface NotificationLogItem {
  id: number;
  channel: 'IN_APP' | 'ZALO_OA' | 'ZALO_ZBS';
  recipientZaloUid: string | null;
  providerName: string;
  templateId: string | null;
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'SKIPPED';
  externalMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
  recipientUser: UserMini;
}

export interface SystemSettingItem {
  id: number;
  settingKey: string;
  settingValue: Record<string, unknown>;
  category: string;
  description: string | null;
  updatedAt: string;
}

export interface AuditLogItem {
  id: string;
  actorId: number | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  requestId: string | null;
  metadataJson: Record<string, unknown> | null;
  createdAt: string;
  actor: UserMini | null;
}

export type WorkloadStatus = 'OVERLOADED' | 'HIGH' | 'NORMAL' | 'LIGHT';

export interface EmployeeWorkloadItem {
  userId: number;
  employeeCode: string;
  fullName: string;
  jobTitle: string | null;
  hierarchyLevel: HierarchyLevel;
  departmentId: number | null;
  departmentName: string;
  incompleteParentTasks: number;
  incompleteSubtasks: number;
  collaboratorTasks: number;
  totalIncomplete: number;
  overdueCount: number;
  status: WorkloadStatus;
}

export interface OverloadAlertItem {
  employee: EmployeeWorkloadItem;
  excessTasks: number;
  suggestedRebalanceCount: number;
  suggestedReceivers: Array<{
    userId: number;
    employeeCode: string;
    fullName: string;
    departmentName: string;
    totalIncomplete: number;
    sameDepartment: boolean;
  }>;
  message: string;
}

export interface WorkloadOverviewResponse {
  threshold: number;
  lightThreshold: number;
  summary: {
    totalEmployees: number;
    overloadedCount: number;
    highLoadCount: number;
    normalLoadCount: number;
    lightLoadCount: number;
    avgWorkload: number;
    maxWorkload: number;
    minWorkload: number;
  };
  alerts: OverloadAlertItem[];
  employees: EmployeeWorkloadItem[];
}

export type HandoverReasonType =
  | 'LEAVE'
  | 'RESIGNED'
  | 'ABSENT'
  | 'OVERLOAD_REBALANCE'
  | 'OTHER';

export interface HandoverPendingWorkResponse {
  user: {
    id: number;
    employeeCode: string;
    fullName: string;
    jobTitle: string | null;
    departmentName: string;
  };
  tasks: Array<{
    id: number;
    taskCode: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
    progressPercent: number;
    currentDeadline: string;
    role: 'MAIN' | 'COLLABORATOR';
    assignedDepartment: { id: number; name: string } | null;
  }>;
  subtasks: Array<{
    id: number;
    subtaskCode: string;
    title: string;
    parentTaskId: number;
    status: TaskStatus;
    priority: TaskPriority;
    progressPercent: number;
    currentDeadline: string;
    parentTask: { taskCode: string; title: string };
  }>;
  totalIncomplete: number;
}

export interface HandoverRecord {
  id: string;
  handoverCode: string;
  fromUser: { id: number; employeeCode: string; fullName: string; departmentName: string };
  toUser: { id: number; employeeCode: string; fullName: string; departmentName: string };
  performedBy: { id: number; employeeCode: string; fullName: string };
  reasonType: HandoverReasonType;
  reasonLabel: string;
  reasonNote: string;
  transferredTasks: Array<{
    id: number;
    taskCode: string;
    title: string;
    status: TaskStatus;
    role: 'MAIN' | 'COLLABORATOR';
  }>;
  transferredSubtasks: Array<{
    id: number;
    subtaskCode: string;
    title: string;
    parentTaskId: number;
    status: TaskStatus;
  }>;
  totalTransferred: number;
  createdAt: string;
}
