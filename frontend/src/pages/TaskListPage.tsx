import { useQuery } from '@tanstack/react-query';
import { PlusCircle, Repeat, RotateCcw, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { departmentsApi, tasksApi } from '../api/endpoints';
import { OverdueBadge, PriorityBadge, ProgressBar, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { TaskPriority, TaskStatus } from '../types';
import { extractApiError, formatVnDateTime, PRIORITY_LABELS, STATUS_LABELS } from '../utils/format';

export function TaskListPage() {
  const { hasAnyRole } = useAuth();
  const canCreate = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>('');
  const [priority, setPriority] = useState<string>('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [deadlineState, setDeadlineState] = useState<string>('');

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: departmentsApi.list,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['tasks', { page, search, status, priority, departmentId, deadlineState }],
    queryFn: () =>
      tasksApi.list({
        page,
        limit: 15,
        search: search || undefined,
        status: status || undefined,
        priority: priority || undefined,
        departmentId: departmentId ? Number(departmentId) : undefined,
        deadlineState: deadlineState || undefined,
      }),
    refetchInterval: 8000,
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Danh sách Công việc</h1>
          <p className="text-sm text-slate-500">Quản lý công việc trực tiếp và công việc phòng ban theo phạm vi quyền</p>
        </div>
        {canCreate && (
          <Link to="/tasks/new" className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            Giao việc mới
          </Link>
        )}
      </div>

      {/* Quick filter pills UX */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { label: 'Tất cả', st: '', dl: '' },
          { label: 'Chờ tiếp nhận', st: 'PENDING_ACCEPTANCE', dl: '' },
          { label: 'Đang thực hiện', st: 'IN_PROGRESS', dl: '' },
          { label: 'Chờ phê duyệt', st: 'SUBMITTED', dl: '' },
          { label: 'Yêu cầu sửa', st: 'REVISION_REQUIRED', dl: '' },
          { label: 'Quá hạn', st: '', dl: 'OVERDUE' },
          { label: 'Hoàn thành', st: 'COMPLETED', dl: '' },
        ].map((pill) => {
          const active = status === pill.st && deadlineState === pill.dl;
          return (
            <button
              key={pill.label}
              type="button"
              onClick={() => {
                setStatus(pill.st);
                setDeadlineState(pill.dl);
                setPage(1);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                active
                  ? 'border-navy-700 bg-navy-700 text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-navy-300 hover:bg-navy-50'
              }`}
            >
              {pill.label}
            </button>
          );
        })}
        {(search || status || priority || departmentId || deadlineState) && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatus('');
              setPriority('');
              setDepartmentId('');
              setDeadlineState('');
              setPage(1);
            }}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
          >
            <RotateCcw className="h-3 w-3" />
            Xóa bộ lọc
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm mã việc, tiêu đề..."
            className="input-field pl-9"
          />
        </div>

        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">Tất cả trạng thái</option>
          {(Object.keys(STATUS_LABELS) as TaskStatus[]).map((st) => (
            <option key={st} value={st}>
              {STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        <select
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">Tất cả độ ưu tiên</option>
          {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>

        <select
          value={departmentId}
          onChange={(e) => {
            setDepartmentId(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">Tất cả phòng ban</option>
          {departments?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <select
          value={deadlineState}
          onChange={(e) => {
            setDeadlineState(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">Tất cả tình trạng hạn</option>
          <option value="OVERDUE">Quá hạn</option>
          <option value="DUE_TODAY">Hết hạn hôm nay</option>
          <option value="DUE_24H">Trong 24 giờ tới</option>
          <option value="DUE_3D">Trong 3 ngày tới</option>
          <option value="AT_RISK">Có nguy cơ trễ hạn</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : !data?.items.length ? (
        <EmptyState
          title="Không tìm thấy công việc phù hợp"
          description="Thử thay đổi bộ lọc hoặc tạo công việc mới."
          action={
            canCreate ? (
              <Link to="/tasks/new" className="btn-primary">
                Giao việc mới
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Công việc</th>
                  <th className="px-4 py-3">Loại giao</th>
                  <th className="px-4 py-3">Người phụ trách</th>
                  <th className="px-4 py-3">Ưu tiên</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Tiến độ</th>
                  <th className="px-4 py-3">Hạn hiện tại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {data.items.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/tasks/${t.id}`} className="font-semibold text-navy-900 hover:underline">
                        {t.title}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono">{t.taskCode}</span>
                        {t.recurrence?.type === 'WEEKLY' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-leaf-50 px-2 py-0.5 text-[11px] font-semibold text-leaf-700">
                            <Repeat className="h-3 w-3" />
                            Định kỳ hằng tuần
                          </span>
                        )}
                        {t._count && t._count.subtasks > 0 && (
                          <span>• {t._count.subtasks} việc con</span>
                        )}
                        {t._count && t._count.files > 0 && (
                          <span>• {t._count.files} tệp</span>
                        )}
                        <OverdueBadge isOverdue={t.isOverdue} isAtRisk={t.isAtRisk} />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs">
                      <span
                        className={`rounded-md px-2 py-0.5 font-medium ${
                          t.assignmentType === 'DEPARTMENT'
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {t.assignmentType === 'DEPARTMENT' ? 'Phòng ban' : 'Trực tiếp'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{t.mainAssignee.fullName}</div>
                      {t.assignedDepartment && (
                        <div className="text-xs text-slate-500">{t.assignedDepartment.name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={t.status} submissionNote={t.submissionNote} />
                    </td>
                    <td className="w-36 px-4 py-3">
                      <ProgressBar value={t.progressPercent} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                      {formatVnDateTime(t.currentDeadline)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Tổng <span className="font-semibold text-slate-900">{data.pagination.total}</span> công việc — Trang{' '}
              {data.pagination.page}/{data.pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="btn-secondary px-3 py-1 text-xs"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="btn-secondary px-3 py-1 text-xs"
              >
                Sau
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
