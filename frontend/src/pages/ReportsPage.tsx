import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { departmentsApi, reportsApi } from '../api/endpoints';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { TaskPriority, TaskStatus } from '../types';
import { extractApiError, PRIORITY_LABELS, STATUS_LABELS } from '../utils/format';

export function ReportsPage() {
  const [departmentId, setDepartmentId] = useState('');
  const [priority, setPriority] = useState('');
  const [status, setStatus] = useState('');

  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'performance', { departmentId, priority, status }],
    queryFn: () =>
      reportsApi.performance({
        departmentId: departmentId ? Number(departmentId) : undefined,
        priority: priority || undefined,
        status: status || undefined,
      }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <BarChart3 className="h-5 w-5 text-navy-800" />
          Báo cáo & Phân tích Hiệu suất
        </h1>
        <p className="text-sm text-slate-500">
          Tỷ lệ hoàn thành đúng hạn, quá hạn, số lần gia hạn và tách bạch công việc chờ phụ thuộc bên ngoài
        </p>
      </div>

      {/* Filters */}
      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="input-field">
          <option value="">Tất cả phòng ban</option>
          {departments?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input-field">
          <option value="">Tất cả độ ưu tiên</option>
          {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-field">
          <option value="">Tất cả trạng thái</option>
          {(Object.keys(STATUS_LABELS) as TaskStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error || !data ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="card p-4">
              <div className="text-xs text-slate-500">Tỷ lệ hoàn thành đúng hạn</div>
              <div className="mt-1 text-2xl font-bold text-emerald-600">{data.summary.onTimeCompletionRate}%</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Tỷ lệ hoàn thành trễ hạn</div>
              <div className="mt-1 text-2xl font-bold text-rose-600">{data.summary.overdueCompletionRate}%</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Thời gian hoàn thành TB</div>
              <div className="mt-1 text-2xl font-bold text-navy-900">{data.summary.avgCompletionHours} giờ</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Lượt gia hạn / Chờ phụ thuộc</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {data.summary.totalExtensions} <span className="text-sm font-normal text-slate-500">/ {data.summary.externalDependencyWaitingCount} WAITING</span>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="mb-4 text-base font-semibold text-slate-900">Biểu đồ hiệu suất theo Phòng ban</h2>
            {data.byDepartment.length === 0 ? (
              <EmptyState title="Chưa có dữ liệu phòng ban phù hợp bộ lọc" />
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.byDepartment}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="code" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="total" name="Tổng việc" fill="#1e3a5f" />
                    <Bar dataKey="onTime" name="Đúng hạn" fill="#10b981" />
                    <Bar dataKey="overdue" name="Quá hạn" fill="#e11d48" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Tổng hợp theo Nhân viên</h2>
            </div>
            {data.byEmployee.length === 0 ? (
              <div className="p-6">
                <EmptyState title="Chưa có dữ liệu nhân viên" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Nhân viên</th>
                      <th className="px-4 py-3 text-right">Tổng việc</th>
                      <th className="px-4 py-3 text-right">Hoàn thành</th>
                      <th className="px-4 py-3 text-right">Đúng hạn</th>
                      <th className="px-4 py-3 text-right">Đang quá hạn</th>
                      <th className="px-4 py-3 text-right">Lượt gia hạn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {data.byEmployee.map((e) => (
                      <tr key={e.userId}>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {e.employeeCode} — {e.fullName}
                        </td>
                        <td className="px-4 py-3 text-right">{e.total}</td>
                        <td className="px-4 py-3 text-right text-emerald-700 font-medium">{e.completed}</td>
                        <td className="px-4 py-3 text-right">{e.onTime}</td>
                        <td className="px-4 py-3 text-right text-rose-600 font-medium">{e.overdue}</td>
                        <td className="px-4 py-3 text-right">{e.extensions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
