import { AlertTriangle } from 'lucide-react';
import { HierarchyLevel, RoleCode, TaskPriority, TaskStatus } from '../../types';
import {
  extractDeclineReason,
  HIERARCHY_COLORS,
  HIERARCHY_LABELS,
  PRIORITY_COLORS,
  PRIORITY_LABELS,
  ROLE_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
} from '../../utils/format';

export function StatusBadge({ status, submissionNote }: { status: TaskStatus; submissionNote?: string | null }) {
  const isDeclined = status === 'REVISION_REQUIRED' && !!extractDeclineReason(submissionNote);
  if (isDeclined) {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
        Từ chối tiếp nhận
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_COLORS[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs ${PRIORITY_COLORS[priority]}`}>
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

export function OverdueBadge({ isOverdue, isAtRisk }: { isOverdue?: boolean; isAtRisk?: boolean }) {
  if (isOverdue) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
        <AlertTriangle className="h-3 w-3" />
        Quá hạn
      </span>
    );
  }
  if (isAtRisk) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
        Nguy cơ trễ
      </span>
    );
  }
  return null;
}

export function RoleBadge({ role }: { role: RoleCode }) {
  return (
    <span className="inline-flex items-center rounded-md bg-navy-50 px-2 py-0.5 text-xs font-medium text-navy-800">
      {ROLE_LABELS[role]}
    </span>
  );
}

export function HierarchyBadge({ level }: { level?: HierarchyLevel }) {
  if (!level) return null;
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs ${HIERARCHY_COLORS[level]}`}>
      {HIERARCHY_LABELS[level]}
    </span>
  );
}

export function ProgressBar({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
        <div
          className={`h-full rounded-full transition-all ${
            clamped === 100 ? 'bg-leaf-500' : clamped >= 50 ? 'bg-navy-600' : 'bg-amber-500'
          }`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className="w-9 text-right text-xs font-medium text-slate-600">{clamped}%</span>
    </div>
  );
}
