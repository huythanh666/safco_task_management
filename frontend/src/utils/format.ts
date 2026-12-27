import { ApprovalStatus, HierarchyLevel, RoleCode, TaskPriority, TaskStatus } from '../types';

export const HIERARCHY_RANK: Record<HierarchyLevel, number> = {
  SSS: 4,
  SS: 3,
  S: 2,
  STAFF: 1,
};

export const HIERARCHY_LABELS: Record<HierarchyLevel, string> = {
  SSS: 'Ban điều hành',
  SS: 'Quản lý',
  S: 'Trưởng nhóm',
  STAFF: 'Nhân viên',
};

export const HIERARCHY_COLORS: Record<HierarchyLevel, string> = {
  SSS: 'bg-rose-100 text-rose-800 border-rose-200 font-bold',
  SS: 'bg-purple-100 text-purple-800 border-purple-200 font-semibold',
  S: 'bg-amber-100 text-amber-800 border-amber-200 font-semibold',
  STAFF: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const DECLINE_PREFIX = '[TỪ CHỐI TIẾP NHẬN]';

export const WEEKDAY_OPTIONS: Array<{ value: number; short: string; full: string }> = [
  { value: 1, short: 'T2', full: 'Thứ 2' },
  { value: 2, short: 'T3', full: 'Thứ 3' },
  { value: 3, short: 'T4', full: 'Thứ 4' },
  { value: 4, short: 'T5', full: 'Thứ 5' },
  { value: 5, short: 'T6', full: 'Thứ 6' },
  { value: 6, short: 'T7', full: 'Thứ 7' },
  { value: 0, short: 'CN', full: 'Chủ nhật' },
];

export function formatWeekdaysSummary(weekdays: number[]): string {
  const map = new Map(WEEKDAY_OPTIONS.map((w) => [w.value, w.full]));
  const ordered = WEEKDAY_OPTIONS.filter((w) => weekdays.includes(w.value)).map((w) => map.get(w.value));
  return ordered.length ? ordered.join(', ') : 'Chưa chọn ngày';
}

export function extractDeclineReason(submissionNote?: string | null): string | null {
  if (!submissionNote || !submissionNote.startsWith(DECLINE_PREFIX)) return null;
  return submissionNote.slice(DECLINE_PREFIX.length).trim();
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  NEW: 'Mới tạo',
  PENDING_ACCEPTANCE: 'Chờ tiếp nhận',
  ACCEPTED: 'Đã tiếp nhận',
  IN_PROGRESS: 'Đang thực hiện',
  WAITING: 'Đang chờ phụ thuộc',
  SUBMITTED: 'Đã nộp kết quả',
  REVISION_REQUIRED: 'Yêu cầu chỉnh sửa',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
};

export const STATUS_COLORS: Record<TaskStatus, string> = {
  NEW: 'bg-slate-100 text-slate-700 border-slate-200',
  PENDING_ACCEPTANCE: 'bg-amber-50 text-amber-700 border-amber-200',
  ACCEPTED: 'bg-sky-50 text-sky-700 border-sky-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 border-blue-200',
  WAITING: 'bg-purple-50 text-purple-700 border-purple-200',
  SUBMITTED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  REVISION_REQUIRED: 'bg-orange-50 text-orange-700 border-orange-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200 line-through',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
  URGENT: 'Khẩn cấp',
};

export const PRIORITY_COLORS: Record<TaskPriority, string> = {
  LOW: 'bg-slate-100 text-slate-600',
  MEDIUM: 'bg-blue-50 text-blue-700',
  HIGH: 'bg-amber-100 text-amber-800',
  URGENT: 'bg-rose-100 text-rose-800 font-semibold',
};

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Quản trị hệ thống',
  DIRECTOR: 'Ban điều hành / Quản lý',
  DEPARTMENT_LEAD: 'Trưởng nhóm',
  EMPLOYEE: 'Nhân viên',
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
};

export function formatVnDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatVnDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function toLocalDateTimeInputValue(date: Date = new Date()): string {
  // Format as YYYY-MM-DDTHH:mm in Asia/Ho_Chi_Minh (UTC+7)
  const vnMs = date.getTime() + 7 * 60 * 60 * 1000;
  const vn = new Date(vnMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}T${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

export function fromVnDateTimeInputToIso(localValue: string): string {
  // Treat datetime-local string as Asia/Ho_Chi_Minh (+07:00)
  return new Date(`${localValue}:00+07:00`).toISOString();
}

export function extractApiError(err: unknown, fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.'): string {
  if (err && typeof err === 'object' && 'response' in err) {
    const resp = (err as { response?: { data?: { error?: { message?: string } } } }).response;
    if (resp?.data?.error?.message) return resp.data.error.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function extractApiErrorInfo<T = unknown>(err: unknown): { code?: string; message: string; details?: T } {
  if (err && typeof err === 'object' && 'response' in err) {
    const resp = (err as { response?: { data?: { error?: { code?: string; message?: string; details?: T } } } }).response;
    if (resp?.data?.error) {
      return {
        code: resp.data.error.code,
        message: resp.data.error.message || 'Đã xảy ra lỗi.',
        details: resp.data.error.details,
      };
    }
  }
  return { message: extractApiError(err) };
}
