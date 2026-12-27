import { useQuery } from '@tanstack/react-query';
import { ExternalLink, GitBranch } from 'lucide-react';
import { Link } from 'react-router-dom';
import { tasksApi } from '../api/endpoints';
import { OverdueBadge, PriorityBadge, ProgressBar, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { extractApiError, formatVnDateTime } from '../utils/format';

export function SubtasksPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tasks', 'for-subtasks'],
    queryFn: () => tasksApi.list({ page: 1, limit: 50, assignmentType: 'DEPARTMENT' }),
  });

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorAlert message={extractApiError(error)} />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Quản lý Công việc con (Phòng ban)</h1>
        <p className="text-sm text-slate-500">
          Danh sách các công việc cấp phòng ban để Trưởng nhóm chia nhỏ công việc con và theo dõi nhân viên thực hiện
        </p>
      </div>

      {!data?.items.length ? (
        <EmptyState
          title="Chưa có công việc cấp phòng ban nào"
          description="Khi Ban điều hành hoặc Quản lý giao việc cho Phòng ban, công việc sẽ hiển thị tại đây để Trưởng nhóm phân bổ công việc con."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.items.map((task) => (
            <div key={task.id} className="card p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-500">{task.taskCode}</span>
                    <StatusBadge status={task.status} />
                    <PriorityBadge priority={task.priority} />
                    <OverdueBadge isOverdue={task.isOverdue} isAtRisk={task.isAtRisk} />
                  </div>
                  <Link
                    to={`/tasks/${task.id}`}
                    className="mt-1.5 block text-base font-semibold text-navy-900 hover:underline"
                  >
                    {task.title}
                  </Link>
                </div>
                <Link
                  to={`/tasks/${task.id}`}
                  className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs"
                  title="Mở chi tiết & chia subtask"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Chi tiết
                </Link>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div>
                  Phòng ban: <span className="font-medium text-slate-900">{task.assignedDepartment?.name ?? '—'}</span>
                </div>
                <div>
                  Phụ trách chính: <span className="font-medium text-slate-900">{task.mainAssignee.fullName}</span>
                </div>
                <div>
                  Số việc con:{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-navy-800">
                    <GitBranch className="h-3 w-3" />
                    {task._count?.subtasks ?? 0}
                  </span>
                </div>
                <div>
                  Hạn cha: <span className="font-medium text-slate-900">{formatVnDateTime(task.currentDeadline)}</span>
                </div>
              </div>

              <ProgressBar value={task.progressPercent} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
