import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GripVertical, Info } from 'lucide-react';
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
  const qc = useQueryClient();
  const [departmentId, setDepartmentId] = useState('');
  const [draggingTask, setDraggingTask] = useState<{ id: number; fromStatus: TaskStatus } | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });

  const { data: columns, isLoading, error } = useQuery({
    queryKey: ['tasks', 'kanban', departmentId],
    queryFn: () => tasksApi.kanban(departmentId ? Number(departmentId) : undefined),
    refetchInterval: 10000,
  });

  const moveMut = useMutation({
    mutationFn: (args: { taskId: number; targetStatus: TaskStatus }) =>
      tasksApi.kanbanMove(args.taskId, args.targetStatus),
    onSuccess: () => {
      setMoveError(null);
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (e) => {
      setMoveError(extractApiError(e, 'Không thể chuyển trạng thái công việc này.'));
    },
  });

  const handleDropOnColumn = (targetStatus: TaskStatus) => {
    setDragOverCol(null);
    if (!draggingTask) return;
    const { id, fromStatus } = draggingTask;
    setDraggingTask(null);
    if (fromStatus === targetStatus) return;
    setMoveError(null);
    moveMut.mutate({ taskId: id, targetStatus });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Bảng Kanban Công việc</h1>
          <p className="text-sm text-slate-500">
            Kéo &amp; thả thẻ công việc sang cột mới để cập nhật trạng thái trực quan (tuân thủ phân quyền hệ thống)
          </p>
        </div>
        <select
          value={departmentId}
          onChange={(e) => setDepartmentId(e.target.value)}
          className="input-field w-full sm:w-64"
        >
          <option value="">Tất cả phòng ban trong phạm vi</option>
          {departments?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-navy-100 bg-navy-50/50 px-3.5 py-2 text-xs text-navy-800">
        <Info className="h-4 w-4 shrink-0 text-navy-600" />
        <span>
          <strong>Mẹo thao tác:</strong> Nắm giữ biểu tượng kéo ở góc thẻ rồi thả vào cột đích (VD:{' '}
          <em>Chờ tiếp nhận → Đã tiếp nhận → Đang thực hiện → Đã nộp kết quả → Hoàn thành</em>).
        </span>
      </div>

      {moveError && <ErrorAlert message={moveError} />}

      {isLoading ? (
        <LoadingState />
      ) : error || !columns ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {KANBAN_COLUMNS.map((colStatus) => {
            const list = columns[colStatus] ?? [];
            const isOver = dragOverCol === colStatus && draggingTask?.fromStatus !== colStatus;
            return (
              <div
                key={colStatus}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverCol !== colStatus) setDragOverCol(colStatus);
                }}
                onDragLeave={() => {
                  if (dragOverCol === colStatus) setDragOverCol(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnColumn(colStatus);
                }}
                className={`flex w-80 shrink-0 flex-col rounded-xl border transition ${
                  isOver
                    ? 'border-leaf-500 bg-leaf-50/60 ring-2 ring-leaf-400/50'
                    : 'border-slate-200 bg-slate-50/80'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-3">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    {STATUS_LABELS[colStatus]}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 shadow-xs">
                    {list.length}
                  </span>
                </div>
                <div className="min-h-[140px] flex-1 space-y-2.5 p-2.5">
                  {list.length === 0 ? (
                    <div
                      className={`rounded-lg border border-dashed py-6 text-center text-xs ${
                        isOver ? 'border-leaf-500 bg-white text-leaf-700 font-semibold' : 'border-slate-200 text-slate-400'
                      }`}
                    >
                      {isOver ? 'Thả công việc vào đây' : 'Trống'}
                    </div>
                  ) : (
                    list.map((t) => {
                      const isDragging = draggingTask?.id === t.id;
                      return (
                        <div
                          key={t.id}
                          draggable
                          onDragStart={() => {
                            setDraggingTask({ id: t.id, fromStatus: colStatus });
                            setMoveError(null);
                          }}
                          onDragEnd={() => {
                            setDraggingTask(null);
                            setDragOverCol(null);
                          }}
                          className={`group rounded-lg border bg-white p-3 shadow-xs transition cursor-grab active:cursor-grabbing ${
                            isDragging
                              ? 'border-navy-500 opacity-50 ring-2 ring-navy-300'
                              : 'border-slate-200 hover:border-navy-400 hover:shadow-sm'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <GripVertical className="h-3.5 w-3.5 text-slate-300 group-hover:text-navy-500" />
                              <span className="font-mono text-[11px] text-slate-500">{t.taskCode}</span>
                            </div>
                            <PriorityBadge priority={t.priority} />
                          </div>
                          <Link
                            to={`/tasks/${t.id}`}
                            className="mt-1.5 block line-clamp-2 text-sm font-semibold text-slate-900 hover:text-navy-700 hover:underline"
                          >
                            {t.title}
                          </Link>
                          <div className="mt-2">
                            <ProgressBar value={t.progressPercent} />
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                            <span className="truncate">{t.mainAssignee.fullName}</span>
                            <span className="shrink-0">{formatVnDateTime(t.currentDeadline)}</span>
                          </div>
                          {extractDeclineReason(t.submissionNote) && (
                            <div className="mt-1.5 inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              Từ chối nhận việc
                            </div>
                          )}
                          {(t.isOverdue || t.isAtRisk) && (
                            <div className="mt-1.5">
                              <OverdueBadge isOverdue={t.isOverdue} isAtRisk={t.isAtRisk} />
                            </div>
                          )}
                        </div>
                      );
                    })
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
