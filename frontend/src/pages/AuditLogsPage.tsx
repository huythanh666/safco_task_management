import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { auditApi } from '../api/endpoints';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { extractApiError, formatVnDateTime } from '../utils/format';

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [resourceType, setResourceType] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['audit-logs', { page, action, resourceType }],
    queryFn: () =>
      auditApi.list({
        page,
        limit: 25,
        action: action || undefined,
        resourceType: resourceType || undefined,
      }),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <ShieldCheck className="h-5 w-5 text-navy-800" />
          Nhật ký Kiểm toán Bảo mật (Audit Logs)
        </h1>
        <p className="text-sm text-slate-500">Ghi nhận mọi thao tác đăng nhập, phân quyền, giao việc và thay đổi cấu hình</p>
      </div>

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <input
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
          placeholder="Lọc theo mã hành động (VD: AUTH_LOGIN, TASK_CREATED)..."
          className="input-field"
        />
        <select
          value={resourceType}
          onChange={(e) => {
            setResourceType(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">Tất cả đối tượng</option>
          <option value="User">User</option>
          <option value="Department">Department</option>
          <option value="Task">Task</option>
          <option value="Role">Role</option>
          <option value="SystemSetting">SystemSetting</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : !data?.items.length ? (
        <EmptyState title="Chưa có bản ghi kiểm toán nào" />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Thời gian</th>
                  <th className="px-4 py-3">Người thực hiện</th>
                  <th className="px-4 py-3">Hành động</th>
                  <th className="px-4 py-3">Đối tượng</th>
                  <th className="px-4 py-3">IP / Request ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {data.items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatVnDateTime(log.createdAt)}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {log.actor ? `${log.actor.employeeCode} — ${log.actor.fullName}` : 'Hệ thống'}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded bg-navy-50 px-2 py-0.5 font-mono font-semibold text-navy-800">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {log.resourceType} {log.resourceId ? `#${log.resourceId}` : ''}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{log.ipAddress ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Tổng {data.pagination.total} bản ghi — Trang {data.pagination.page}/{data.pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="btn-secondary px-3 py-1 text-xs"
              >
                Trước
              </button>
              <button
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
