import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { departmentsApi, tasksApi } from '../api/endpoints';
import { OverdueBadge, PriorityBadge, ProgressBar } from '../components/ui/Badges';
import { ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { TaskStatus } from '../types';
import { extractApiError, extractDeclineReason, formatVnDateTime, STATUS_LABELS } from '../utils/format';

const KANBAN_COLUMNS: TaskStatus[] = [
  'PENDING_ACCEPTANCE',
  'ACCEPTED',
  'IN_PROGRESS',
  'WAITING',
  'SUBMITTED',
  'REVISION_REQUIRED',
  'COMPLETED',
];

export function KanbanPage() {
  const [departmentId, setDepartmentId] = useState('');
  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });

  const { data: columns, isLoading, error } = useQuery({
    queryKey: ['tasks', 'kanban', departmentId],
    queryFn: () => tasksApi.kanban(departmentId ? Number(departmentId) : undefined),
    refetchInterval: 10000,
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Bảng Kanban Công việc</h1>
          <p className="text-sm text-slate-500">Theo dõi trực quan công việc theo từng giai đoạn xử lý</p>
        </div>
        <select
          value={departmentId}
          onChange={(e) => setDepartmentId(e.target.value)}
          className="input-field w-full sm:w-64"
        >
          <option value="">Tất cả phòng ban</option>
          {departments?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {KANBAN_COLUMNS.map((st) => {
            const items = columns?.[st] ?? [];
            return (
              <div
                key={st}
                className="flex w-72 shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-100/70 p-3"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    {STATUS_LABELS[st]}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 shadow-xs">
                    {items.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {items.map((t) => (
                    <Link
                      key={t.id}
                      to={`/tasks/${t.id}`}
                      className="block rounded-lg border border-slate-200 bg-white p-3 shadow-xs transition hover:border-navy-400 hover:shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] text-slate-500">{t.taskCode}</span>
                        <PriorityBadge priority={t.priority} />
                      </div>
                      <div className="mt-1.5 text-sm font-semibold text-slate-900 line-clamp-2">{t.title}</div>
                      <div className="mt-2">
                        <ProgressBar value={t.progressPercent} />
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate">{t.mainAssignee.fullName}</span>
                        <span>{formatVnDateTime(t.currentDeadline).split(' ')[0]}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {extractDeclineReason(t.submissionNote) && (
                          <span className="inline-flex items-center rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Từ chối tiếp nhận
                          </span>
                        )}
                        <OverdueBadge isOverdue={t.isOverdue} isAtRisk={t.isAtRisk} />
                      </div>
                    </Link>
                  ))}
                  {items.length === 0 && (
                    <div className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-xs text-slate-400">
                      Trống
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
