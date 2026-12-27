import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LogOut,
  Monitor,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { auditApi } from '../api/endpoints';
import { HierarchyBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { extractApiError, formatVnDateTime } from '../utils/format';

type HistoryTab = 'history' | 'sessions';

function parseUserAgent(ua?: string | null): string {
  if (!ua) return 'Không xác định';
  let browser = 'Trình duyệt khác';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browser = 'Google Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Safari';
  else if (ua.includes('Python') || ua.includes('curl')) browser = 'API / Script';

  let os = '';
  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
  else if (ua.includes('Mac OS')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';

  return os ? `${browser} • ${os}` : browser;
}

const ACTION_BADGE: Record<string, { label: string; cls: string }> = {
  AUTH_LOGIN_SUCCESS: {
    label: 'Đăng nhập thành công',
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  AUTH_LOGIN_FAILED: {
    label: 'Đăng nhập thất bại',
    cls: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  AUTH_LOGOUT: {
    label: 'Đăng xuất',
    cls: 'border-slate-200 bg-slate-100 text-slate-600',
  },
  AUTH_PASSWORD_CHANGED: {
    label: 'Đổi mật khẩu',
    cls: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  AUTH_REFRESH_REUSE_DETECTED: {
    label: 'Cảnh báo tái sử dụng token',
    cls: 'border-amber-300 bg-amber-50 text-amber-800',
  },
};

const REASON_LABELS: Record<string, string> = {
  WRONG_PASSWORD: 'Sai mật khẩu',
  ACCOUNT_NOT_FOUND: 'Tài khoản không tồn tại',
  ACCOUNT_INACTIVE: 'Tài khoản đang bị khóa / ngừng hoạt động',
};

export function LoginHistoryPage() {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['SUPER_ADMIN']);
  const qc = useQueryClient();

  const [tab, setTab] = useState<HistoryTab>('history');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['login-history', { page, search, action, fromDate, toDate }],
    queryFn: () =>
      auditApi.loginHistory({
        page,
        limit: 25,
        search: search || undefined,
        action: action || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
  });

  const {
    data: sessions,
    isLoading: sessionsLoading,
    refetch: refetchSessions,
  } = useQuery({
    queryKey: ['active-sessions'],
    queryFn: auditApi.activeSessions,
    enabled: tab === 'sessions',
  });

  const revokeMut = useMutation({
    mutationFn: (sessionId: number) => auditApi.revokeSession(sessionId),
    onSuccess: () => {
      setErrMsg(null);
      setOkMsg('Đã thu hồi phiên đăng nhập thành công.');
      qc.invalidateQueries({ queryKey: ['active-sessions'] });
      qc.invalidateQueries({ queryKey: ['login-history'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <KeyRound className="h-5 w-5 text-navy-800" />
            Quản lý Lịch sử Đăng nhập
          </h1>
          <p className="text-sm text-slate-500">
            Theo dõi thời điểm truy cập, thiết bị, địa chỉ IP, cảnh báo sai mật khẩu và quản lý phiên đang hoạt động
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            refetch();
            if (tab === 'sessions') refetchSessions();
          }}
          className="btn-secondary text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          Làm mới dữ liệu
        </button>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}
      {okMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {okMsg}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đăng nhập hôm nay</span>
            <CheckCircle2 className="h-4 w-4 text-leaf-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-navy-900">{summary?.loginsToday ?? 0}</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Thất bại hôm nay</span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-600">{summary?.failedToday ?? 0}</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Nhân sự truy cập hôm nay</span>
            <Users className="h-4 w-4 text-navy-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{summary?.uniqueUsersToday ?? 0}</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Tổng lượt 7 ngày qua</span>
            <Activity className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{summary?.loginsLast7Days ?? 0}</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Phiên đang hoạt động</span>
            <Monitor className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700">{summary?.activeSessionsCount ?? 0}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            tab === 'history' ? 'bg-navy-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          Nhật ký Đăng nhập &amp; Đăng xuất
        </button>
        <button
          type="button"
          onClick={() => setTab('sessions')}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            tab === 'sessions' ? 'bg-navy-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          Phiên đang hoạt động ({summary?.activeSessionsCount ?? 0})
        </button>
      </div>

      {tab === 'history' && (
        <>
          {/* Filters */}
          <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm tên, mã NV, tài khoản, IP..."
                className="input-field pl-9"
              />
            </div>
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className="input-field"
            >
              <option value="">Tất cả sự kiện đăng nhập</option>
              <option value="AUTH_LOGIN_SUCCESS">Đăng nhập thành công</option>
              <option value="AUTH_LOGIN_FAILED">Đăng nhập thất bại</option>
              <option value="AUTH_LOGOUT">Đăng xuất</option>
              <option value="AUTH_PASSWORD_CHANGED">Đổi mật khẩu</option>
              <option value="AUTH_REFRESH_REUSE_DETECTED">Cảnh báo bảo mật token</option>
            </select>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="input-field"
              title="Từ ngày"
            />
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="input-field"
              title="Đến ngày"
            />
          </div>

          {isLoading ? (
            <LoadingState />
          ) : error ? (
            <ErrorAlert message={extractApiError(error)} />
          ) : !data?.items.length ? (
            <EmptyState
              title="Chưa có lịch sử đăng nhập phù hợp"
              description="Thử thay đổi bộ lọc thời gian hoặc từ khóa tìm kiếm."
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Thời gian (Giờ VN)</th>
                      <th className="px-4 py-3">Nhân sự / Tên đăng nhập</th>
                      <th className="px-4 py-3">Trạng thái sự kiện</th>
                      <th className="px-4 py-3">Thiết bị / Trình duyệt</th>
                      <th className="px-4 py-3">Địa chỉ IP</th>
                      <th className="px-4 py-3">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {data.items.map((row) => {
                      const badge = ACTION_BADGE[row.action] ?? {
                        label: row.action,
                        cls: 'border-slate-200 bg-slate-50 text-slate-700',
                      };
                      const meta = row.metadataJson ?? {};
                      const reasonCode = typeof meta.reason === 'string' ? meta.reason : null;
                      const attemptedLogin =
                        typeof meta.attemptedLogin === 'string'
                          ? meta.attemptedLogin
                          : typeof meta.loginIdentifier === 'string'
                          ? meta.loginIdentifier
                          : null;

                      return (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-700">
                            {formatVnDateTime(row.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            {row.actor ? (
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900">{row.actor.fullName}</span>
                                  <HierarchyBadge level={row.actor.hierarchyLevel} />
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  {row.actor.employeeCode} • {row.actor.email}
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 text-rose-700">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                <span className="font-medium">
                                  Tài khoản lạ: <code className="font-mono">{attemptedLogin ?? '—'}</code>
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <div className="font-medium">{parseUserAgent(row.userAgent)}</div>
                            {row.userAgent && (
                              <div className="max-w-xs truncate text-[10px] text-slate-400" title={row.userAgent}>
                                {row.userAgent}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                            {row.ipAddress ?? '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {reasonCode ? (
                              <span className="font-medium text-rose-700">
                                {REASON_LABELS[reasonCode] ?? reasonCode}
                              </span>
                            ) : attemptedLogin ? (
                              <span>Tài khoản nhập: {attemptedLogin}</span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Tổng <span className="font-semibold text-slate-900">{data.pagination.total}</span> lượt — Trang{' '}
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
        </>
      )}

      {tab === 'sessions' && (
        <>
          {sessionsLoading ? (
            <LoadingState />
          ) : !sessions?.length ? (
            <EmptyState title="Không có phiên đăng nhập nào đang hoạt động" />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Nhân sự</th>
                      <th className="px-4 py-3">Thiết bị / Trình duyệt</th>
                      <th className="px-4 py-3">Địa chỉ IP</th>
                      <th className="px-4 py-3">Bắt đầu phiên</th>
                      <th className="px-4 py-3">Hết hạn phiên</th>
                      {isAdmin && <th className="px-4 py-3 text-right">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {sessions.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{s.user.fullName}</span>
                            <HierarchyBadge level={s.user.hierarchyLevel} />
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {s.user.employeeCode} • {s.user.email}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{parseUserAgent(s.userAgent)}</td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                          {s.ipAddress ?? '—'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {formatVnDateTime(s.createdAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {formatVnDateTime(s.expiresAt)}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => revokeMut.mutate(s.id)}
                              disabled={revokeMut.isPending}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              Thu hồi phiên
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
