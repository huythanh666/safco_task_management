import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  FolderKanban,
  PlusCircle,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { handoversApi, reportsApi, tasksApi } from '../api/endpoints';
import { OverdueBadge, PriorityBadge, ProgressBar, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { extractApiError, formatVnDateTime } from '../utils/format';

export function DashboardPage() {
  const { user, hasAnyRole } = useAuth();

  const { data: dashboard, isLoading, error } = useQuery({
    queryKey: ['reports', 'dashboard'],
    queryFn: reportsApi.dashboard,
    refetchInterval: 12000,
  });

  const { data: recentTasks } = useQuery({
    queryKey: ['tasks', 'recent-dashboard'],
    queryFn: () => tasksApi.list({ page: 1, limit: 6, sortBy: 'currentDeadline', sortOrder: 'asc' }),
    refetchInterval: 10000,
  });

  const canCreate = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']);
  const { data: workload } = useQuery({
    queryKey: ['workload', 'overview'],
    queryFn: () => handoversApi.workloadOverview(),
    enabled: canCreate,
    refetchInterval: 20000,
  });

  if (isLoading) return <LoadingState label="Đang tổng hợp số liệu điều hành..." />;
  if (error || !dashboard) return <ErrorAlert message={extractApiError(error)} />;

  const { kpis, departmentPerformance, leadSummary, roleView } = dashboard;

  const kpiCards = [
    { label: 'Tổng công việc', value: kpis.totalTasks, icon: FolderKanban, color: 'text-navy-900 bg-navy-50' },
    { label: 'Mới / Chờ tiếp nhận', value: kpis.newTasks, icon: Sparkles, color: 'text-amber-700 bg-amber-50' },
    { label: 'Đang thực hiện', value: kpis.inProgressTasks, icon: TrendingUp, color: 'text-blue-700 bg-blue-50' },
    { label: 'Chờ phê duyệt', value: kpis.awaitingApproval, icon: FileCheck2, color: 'text-indigo-700 bg-indigo-50' },
    { label: 'Sắp đến hạn (3 ngày)', value: kpis.dueSoon, icon: Clock, color: 'text-orange-700 bg-orange-50' },
    { label: 'Quá hạn', value: kpis.overdueTasks, icon: AlertTriangle, color: 'text-rose-700 bg-rose-50' },
    { label: 'Hoàn thành', value: kpis.completedTasks, icon: CheckCircle2, color: 'text-emerald-700 bg-emerald-50' },
    { label: 'Yêu cầu gia hạn chờ duyệt', value: kpis.pendingExtensionApprovals, icon: Clock, color: 'text-purple-700 bg-purple-50' },
  ];

  const roleTitle =
    roleView === 'DIRECTOR'
      ? 'Bảng điều hành — Ban điều hành & Quản lý'
      : roleView === 'DEPARTMENT_LEAD'
      ? 'Bảng điều hành — Trưởng nhóm'
      : 'Bảng công việc Cá nhân';

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{roleTitle}</h1>
          <p className="text-sm text-slate-500">
            Xin chào <span className="font-medium text-slate-800">{user?.fullName}</span> — theo dõi tiến độ, hạn hoàn thành và phê duyệt trực tiếp.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/deadlines" className="btn-secondary">
            <Clock className="h-4 w-4" />
            Xem Deadline ({kpis.overdueTasks} quá hạn)
          </Link>
          {canCreate && (
            <Link to="/tasks/new" className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              Giao việc mới
            </Link>
          )}
        </div>
      </div>

      {/* Overload Alert Banner for Managers */}
      {canCreate && workload && workload.alerts.length > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3.5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="text-xs text-rose-950 space-y-0.5">
              <div className="text-sm font-bold text-rose-800">
                Cảnh báo quá tải: {workload.alerts.length} nhân sự đang có &gt;{workload.threshold} công việc chưa hoàn thành!
              </div>
              <p>{workload.alerts[0].message}</p>
            </div>
          </div>
          <Link to="/workload" className="btn-danger shrink-0 px-3.5 py-2 text-xs">
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Điều phối lại ngay
          </Link>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpiCards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{c.label}</span>
                <div className={`rounded-lg p-2 ${c.color}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">{c.value}</div>
            </div>
          );
        })}
      </div>

      {/* Department Performance Chart & Lead Summary */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Hiệu suất theo Phòng ban</h2>
              <p className="text-xs text-slate-500">So sánh tổng số việc, việc hoàn thành và việc quá hạn</p>
            </div>
            <Link to="/reports" className="text-xs font-medium text-navy-700 hover:underline">
              Xem báo cáo chi tiết →
            </Link>
          </div>
          {departmentPerformance.length === 0 ? (
            <EmptyState
              title="Chưa có dữ liệu phòng ban"
              description="Khi các công việc được giao về phòng ban, biểu đồ tiến độ sẽ tự động cập nhật tại đây."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={departmentPerformance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="total" name="Tổng việc" fill="#145B3A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="completed" name="Hoàn thành" fill="#6FB33F" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="overdue" name="Quá hạn" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card p-5">
          <h2 className="text-base font-semibold text-slate-900">
            {leadSummary ? 'Tổng hợp Công việc con (Subtasks)' : 'Tình trạng Cá nhân'}
          </h2>
          {leadSummary ? (
            <div className="mt-4 space-y-3">
              <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
                <span className="text-slate-600">Tổng subtask đang quản lý</span>
                <span className="font-semibold text-slate-900">{leadSummary.totalSubtasks}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-emerald-50 px-3 py-2.5 text-sm">
                <span className="text-emerald-700">Subtask đã hoàn thành</span>
                <span className="font-semibold text-emerald-800">{leadSummary.completedSubtasks}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-indigo-50 px-3 py-2.5 text-sm">
                <span className="text-indigo-700">Đang chờ Trưởng phòng duyệt</span>
                <span className="font-semibold text-indigo-800">{leadSummary.pendingSubtaskSubmissions}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-rose-50 px-3 py-2.5 text-sm">
                <span className="text-rose-700">Subtask quá hạn</span>
                <span className="font-semibold text-rose-800">{leadSummary.overdueSubtasks}</span>
              </div>

              {leadSummary.employeesWithOverdueSubtasks.length > 0 && (
                <div className="pt-2">
                  <div className="mb-2 text-xs font-semibold uppercase text-slate-500">
                    Nhân sự có subtask quá hạn
                  </div>
                  <div className="space-y-1.5">
                    {leadSummary.employeesWithOverdueSubtasks.map((e) => (
                      <div key={e.userId} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{e.fullName}</span>
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-700">
                          {e.overdueCount} việc
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between rounded-lg bg-amber-50 px-3 py-2.5">
                <span className="text-amber-800">Cần hoàn thành hôm nay</span>
                <span className="font-bold text-amber-900">{kpis.dueToday}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-orange-50 px-3 py-2.5">
                <span className="text-orange-800">Đang yêu cầu chỉnh sửa</span>
                <span className="font-bold text-orange-900">{kpis.revisionRequired}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-rose-50 px-3 py-2.5">
                <span className="text-rose-800">Có nguy cơ trễ hạn</span>
                <span className="font-bold text-rose-900">{kpis.atRiskTasks}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Upcoming Tasks Table */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Công việc sắp đến hạn ưu tiên</h2>
          <Link to="/tasks" className="text-xs font-medium text-navy-700 hover:underline">
            Xem tất cả →
          </Link>
        </div>
        {!recentTasks?.items.length ? (
          <div className="p-6">
            <EmptyState
              title="Chưa có công việc nào"
              description="Bắt đầu bằng việc giao công việc mới cho nhân viên hoặc phòng ban."
              action={
                canCreate ? (
                  <Link to="/tasks/new" className="btn-primary">
                    Giao việc đầu tiên
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Mã / Tiêu đề</th>
                  <th className="px-4 py-3">Phụ trách</th>
                  <th className="px-4 py-3">Ưu tiên</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Tiến độ</th>
                  <th className="px-4 py-3">Hạn hoàn thành</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {recentTasks.items.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/tasks/${t.id}`} className="font-medium text-navy-900 hover:underline">
                        <span className="mr-2 font-mono text-xs text-slate-500">{t.taskCode}</span>
                        {t.title}
                      </Link>
                      <div className="mt-1">
                        <OverdueBadge isOverdue={t.isOverdue} isAtRisk={t.isAtRisk} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div>{t.mainAssignee.fullName}</div>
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
        )}
      </div>
    </div>
  );
}
