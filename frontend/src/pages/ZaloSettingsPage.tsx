import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Link2,
  MessageSquareCode,
  RefreshCw,
  Save,
  Send,
  Unlink,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { zaloApi } from '../api/endpoints';
import { EmptyState, ErrorAlert, LoadingState, Modal } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { ZaloEmployeeLinkRow } from '../types';
import { extractApiError, formatVnDateTime } from '../utils/format';

type ZaloTab = 'config' | 'employees' | 'logs';

export function ZaloSettingsPage() {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['SUPER_ADMIN']);
  const qc = useQueryClient();

  const [tab, setTab] = useState<ZaloTab>('config');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // Config form state
  const [oaId, setOaId] = useState('');
  const [oaName, setOaName] = useState('');
  const [appId, setAppId] = useState('');
  const [providerMode, setProviderMode] = useState<'MOCK' | 'LIVE'>('MOCK');
  const [isActive, setIsActive] = useState(true);
  const [webhookSecret, setWebhookSecret] = useState('');

  // Test send state
  const [testUserId, setTestUserId] = useState('');
  const [testMessage, setTestMessage] = useState(
    'SAFCO - THÔNG BÁO KIỂM THỬ\nHệ thống SAFCO Giao Việc đã kết nối thành công với Zalo OA.'
  );

  // Link modal state
  const [linkTarget, setLinkTarget] = useState<ZaloEmployeeLinkRow | null>(null);
  const [zaloUid, setZaloUid] = useState('');
  const [zaloDisplay, setZaloDisplay] = useState('');

  // Logs filter
  const [logPage, setLogPage] = useState(1);
  const [logStatus, setLogStatus] = useState('');

  const { data: config, isLoading } = useQuery({
    queryKey: ['zalo', 'config'],
    queryFn: zaloApi.getConfig,
  });

  const { data: employees } = useQuery({
    queryKey: ['zalo', 'employees'],
    queryFn: zaloApi.listEmployees,
  });

  const { data: logs } = useQuery({
    queryKey: ['zalo', 'logs', { logPage, logStatus }],
    queryFn: () => zaloApi.listLogs({ page: logPage, limit: 20, status: logStatus || undefined }),
  });

  useEffect(() => {
    if (config) {
      setOaId(config.oaId);
      setOaName(config.oaName);
      setAppId(config.appId);
      setProviderMode(config.providerMode);
      setIsActive(config.isActive);
    }
  }, [config]);

  const saveConfigMut = useMutation({
    mutationFn: () =>
      zaloApi.updateConfig({
        oaId,
        oaName,
        appId,
        providerMode,
        isActive,
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
      }),
    onSuccess: () => {
      setWebhookSecret('');
      setErrMsg(null);
      setOkMsg('Đã lưu cấu hình Zalo OA (các thông tin bí mật đã được mã hóa AES-256-GCM).');
      qc.invalidateQueries({ queryKey: ['zalo', 'config'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const refreshTokenMut = useMutation({
    mutationFn: zaloApi.refreshToken,
    onSuccess: () => {
      setErrMsg(null);
      setOkMsg('Đã làm mới OAuth access token thành công.');
      qc.invalidateQueries({ queryKey: ['zalo', 'config'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const testSendMut = useMutation({
    mutationFn: () => zaloApi.testSend({ userId: Number(testUserId), message: testMessage }),
    onSuccess: (res) => {
      setErrMsg(null);
      setOkMsg(
        `Kết quả gửi thử (${res.providerName}): ${res.status}${res.externalMessageId ? ` — ID: ${res.externalMessageId}` : ''}${res.errorMessage ? ` — ${res.errorMessage}` : ''}`
      );
      qc.invalidateQueries({ queryKey: ['zalo', 'logs'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const linkMut = useMutation({
    mutationFn: () =>
      zaloApi.linkEmployee(linkTarget!.userId, {
        zaloUserId: zaloUid,
        zaloDisplayName: zaloDisplay || linkTarget!.fullName,
        isFollowingOa: true,
      }),
    onSuccess: () => {
      setLinkTarget(null);
      setZaloUid('');
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['zalo'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const unlinkMut = useMutation({
    mutationFn: (userId: number) => zaloApi.unlinkEmployee(userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['zalo'] }),
  });

  if (isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <MessageSquareCode className="h-5 w-5 text-navy-800" />
            Tích hợp Zalo Official Account (OA)
          </h1>
          <p className="text-sm text-slate-500">
            Kết nối Zalo OA OpenAPI chính thức, liên kết Zalo UID nhân viên và theo dõi nhật ký gửi thông báo
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            config?.providerMode === 'LIVE'
              ? 'bg-emerald-100 text-emerald-800'
              : 'bg-amber-100 text-amber-800'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Chế độ: {config?.providerMode ?? 'MOCK'} • Đã liên kết {config?.linkedEmployeeCount ?? 0} nhân viên
        </span>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}
      {okMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {okMsg}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'config' as const, label: 'Cấu hình OA & Gửi thử' },
          { key: 'employees' as const, label: `Liên kết Nhân viên (${employees?.filter((e) => e.zaloLink).length ?? 0}/${employees?.length ?? 0})` },
          { key: 'logs' as const, label: 'Nhật ký gửi thông báo' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === t.key ? 'bg-navy-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'config' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="card p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Thông tin kết nối Zalo OA</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-field text-xs">Zalo OA ID</label>
                <input value={oaId} onChange={(e) => setOaId(e.target.value)} disabled={!isAdmin} className="input-field" />
              </div>
              <div>
                <label className="label-field text-xs">Zalo App ID</label>
                <input value={appId} onChange={(e) => setAppId(e.target.value)} disabled={!isAdmin} className="input-field" />
              </div>
            </div>
            <div>
              <label className="label-field text-xs">Tên hiển thị Official Account</label>
              <input value={oaName} onChange={(e) => setOaName(e.target.value)} disabled={!isAdmin} className="input-field" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-field text-xs">Chế độ Provider</label>
                <select
                  value={providerMode}
                  onChange={(e) => setProviderMode(e.target.value as 'MOCK' | 'LIVE')}
                  disabled={!isAdmin}
                  className="input-field"
                >
                  <option value="MOCK">MOCK (Phát triển / Kiểm thử)</option>
                  <option value="LIVE">LIVE (Zalo OA OpenAPI chính thức)</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={isActive}
                    disabled={!isAdmin}
                    onChange={(e) => setIsActive(e.target.checked)}
                  />
                  Bật gửi thông báo Zalo OA
                </label>
              </div>
            </div>
            {isAdmin && (
              <div>
                <label className="label-field text-xs">
                  Webhook Secret mới (để trống nếu giữ nguyên — {config?.hasWebhookSecret ? 'đã cấu hình' : 'chưa thiết lập'})
                </label>
                <input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder="Nhập mã bí mật Webhook từ Zalo Developers..."
                  className="input-field"
                />
              </div>
            )}
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
              <div>Endpoint Webhook: <code className="font-mono text-navy-800">POST /api/v1/webhooks/zalo</code></div>
              <div>Trạng thái OAuth Token: {config?.hasAccessToken ? `Đã kết nối (hết hạn ${formatVnDateTime(config.tokenExpiresAt)})` : 'Chưa kết nối OAuth'}</div>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => saveConfigMut.mutate()} disabled={saveConfigMut.isPending} className="btn-primary">
                  <Save className="h-4 w-4" />
                  Lưu cấu hình
                </button>
                <button
                  onClick={() => refreshTokenMut.mutate()}
                  disabled={refreshTokenMut.isPending}
                  className="btn-secondary"
                >
                  <RefreshCw className="h-4 w-4" />
                  Làm mới Token
                </button>
              </div>
            )}
          </div>

          <div className="card p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Gửi thử thông báo kiểm tra</h2>
            <div>
              <label className="label-field text-xs">Chọn nhân viên nhận tin</label>
              <select value={testUserId} onChange={(e) => setTestUserId(e.target.value)} className="input-field">
                <option value="">-- Chọn nhân viên --</option>
                {employees?.map((e) => (
                  <option key={e.userId} value={e.userId}>
                    {e.employeeCode} — {e.fullName} {e.zaloLink ? `(UID: ${e.zaloLink.zaloUserId})` : '(Chưa liên kết)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-field text-xs">Nội dung tin nhắn thử nghiệm</label>
              <textarea
                rows={4}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="input-field"
              />
            </div>
            <button
              onClick={() => testSendMut.mutate()}
              disabled={!testUserId || !testMessage.trim() || testSendMut.isPending}
              className="btn-success"
            >
              <Send className="h-4 w-4" />
              Gửi thử qua {config?.providerMode ?? 'MOCK'}
            </button>
          </div>
        </div>
      )}

      {tab === 'employees' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Nhân viên</th>
                  <th className="px-4 py-3">Zalo UID</th>
                  <th className="px-4 py-3">Quan tâm OA</th>
                  <th className="px-4 py-3">Cửa sổ tương tác 48h</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {employees?.map((emp) => (
                  <tr key={emp.userId}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{emp.fullName}</div>
                      <div className="text-xs text-slate-500">{emp.employeeCode} • {emp.email}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {emp.zaloLink?.zaloUserId ?? <span className="text-slate-400">Chưa liên kết</span>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {emp.zaloLink ? (
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            emp.zaloLink.isFollowingOa
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {emp.zaloLink.isFollowingOa ? 'Đang quan tâm' : 'Đã bỏ quan tâm'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {emp.zaloLink ? (
                        emp.zaloLink.within48hWindow ? (
                          <span className="text-emerald-700 font-medium">Hợp lệ (&le; 48h)</span>
                        ) : (
                          <span className="text-amber-700">Quá 48h (cần ZBS Template)</span>
                        )
                      ) : (
                        '—'
                      )}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-2">
                          <button
                            onClick={() => {
                              setLinkTarget(emp);
                              setZaloUid(emp.zaloLink?.zaloUserId ?? '');
                              setZaloDisplay(emp.zaloLink?.zaloDisplayName ?? emp.fullName);
                            }}
                            className="btn-secondary px-2.5 py-1 text-xs"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            {emp.zaloLink ? 'Cập nhật UID' : 'Liên kết'}
                          </button>
                          {emp.zaloLink && (
                            <button
                              onClick={() => unlinkMut.mutate(emp.userId)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Hủy liên kết"
                            >
                              <Unlink className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <select
              value={logStatus}
              onChange={(e) => {
                setLogStatus(e.target.value);
                setLogPage(1);
              }}
              className="input-field w-52"
            >
              <option value="">Tất cả trạng thái gửi</option>
              <option value="SENT">SENT (Đã gửi)</option>
              <option value="FAILED">FAILED (Lỗi)</option>
              <option value="SKIPPED">SKIPPED (Bỏ qua theo chính sách)</option>
            </select>
          </div>
          {!logs?.items.length ? (
            <EmptyState title="Chưa có nhật ký gửi thông báo" />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Thời gian</th>
                      <th className="px-4 py-3">Kênh / Provider</th>
                      <th className="px-4 py-3">Người nhận</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3">Chi tiết / Mã tin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {logs.items.map((l) => (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatVnDateTime(l.createdAt)}</td>
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-navy-800">{l.channel}</span>
                          <div className="text-[11px] text-slate-500">{l.providerName}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{l.recipientUser.fullName}</div>
                          {l.recipientZaloUid && <div className="font-mono text-[10px] text-slate-400">{l.recipientZaloUid}</div>}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              l.status === 'SENT' || l.status === 'DELIVERED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : l.status === 'FAILED'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {l.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {l.externalMessageId && <div className="font-mono">{l.externalMessageId}</div>}
                          {l.errorMessage && <div className="text-rose-600">{l.errorCode}: {l.errorMessage}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal
        open={!!linkTarget}
        title={`Liên kết Zalo UID — ${linkTarget?.fullName ?? ''}`}
        onClose={() => setLinkTarget(null)}
      >
        <div className="space-y-4">
          <div>
            <label className="label-field">Zalo User ID (UID từ Zalo OA) *</label>
            <input
              value={zaloUid}
              onChange={(e) => setZaloUid(e.target.value)}
              placeholder="VD: 1234567890123456789"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field">Tên hiển thị Zalo</label>
            <input
              value={zaloDisplay}
              onChange={(e) => setZaloDisplay(e.target.value)}
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setLinkTarget(null)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => linkMut.mutate()}
              disabled={linkMut.isPending || zaloUid.trim().length < 3}
              className="btn-primary"
            >
              Lưu liên kết
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
