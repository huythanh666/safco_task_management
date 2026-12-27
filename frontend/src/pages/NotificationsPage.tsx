import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { notificationsApi } from '../api/endpoints';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { extractApiError, formatVnDateTime } from '../utils/format';

export function NotificationsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['notifications', { page, unreadOnly }],
    queryFn: () => notificationsApi.list({ page, limit: 20, unreadOnly }),
  });

  const markReadMut = useMutation({
    mutationFn: (id: number) => notificationsApi.markRead(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllMut = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Bell className="h-5 w-5 text-navy-800" />
            Trung tâm Thông báo
          </h1>
          <p className="text-sm text-slate-500">
            Bạn có <span className="font-semibold text-rose-600">{data?.unreadCount ?? 0}</span> thông báo chưa đọc
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => {
                setUnreadOnly(e.target.checked);
                setPage(1);
              }}
            />
            Chỉ hiện chưa đọc
          </label>
          <button
            onClick={() => markAllMut.mutate()}
            disabled={markAllMut.isPending || !data?.unreadCount}
            className="btn-secondary text-xs"
          >
            <CheckCheck className="h-4 w-4" />
            Đánh dấu tất cả đã đọc
          </button>
        </div>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : !data?.items.length ? (
        <EmptyState title="Không có thông báo nào" description="Các cập nhật công việc và nhắc hạn sẽ hiển thị tại đây." />
      ) : (
        <div className="card divide-y divide-slate-100 overflow-hidden">
          {data.items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center ${
                n.isRead ? 'bg-white' : 'bg-blue-50/50'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="h-2 w-2 rounded-full bg-blue-600" />}
                  <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                    {n.type}
                  </span>
                </div>
                <p className="text-sm text-slate-600">{n.body}</p>
                <div className="text-xs text-slate-400">{formatVnDateTime(n.createdAt)}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {n.linkUrl && (
                  <Link
                    to={n.linkUrl}
                    onClick={() => !n.isRead && markReadMut.mutate(n.id)}
                    className="btn-secondary px-3 py-1 text-xs"
                  >
                    Mở việc
                  </Link>
                )}
                {!n.isRead && (
                  <button
                    onClick={() => markReadMut.mutate(n.id)}
                    className="text-xs font-medium text-navy-700 hover:underline"
                  >
                    Đã đọc
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
