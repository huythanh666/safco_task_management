import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Link2,
  Radio,
  RefreshCw,
  Save,
  Send,
  Unlink,
  Webhook,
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

  // Bot config state
  const [botName, setBotName] = useState('');
  const [botAccountName, setBotAccountName] = useState('');
  const [providerMode, setProviderMode] = useState<'MOCK' | 'LIVE'>('LIVE');
  const [isActive, setIsActive] = useState(true);
  const [botToken, setBotToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');

  // Webhook registration
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookRegSecret, setWebhookRegSecret] = useState('safco-bot-webhook-secret-2026');

  // Test send state
  const [testUserId, setTestUserId] = useState('');
  const [directChatId, setDirectChatId] = useState('');
  const [testMessage, setTestMessage] = useState(
    '🤖 SAFCO GIAO VIỆC\nĐây là tin nhắn kiểm thử gửi từ Bot Safco Agent (Zalo Bot Platform).'
  );

  // Link modal state
  const [linkTarget, setLinkTarget] = useState<ZaloEmployeeLinkRow | null>(null);
  const [zaloChatId, setZaloChatId] = useState('');
  const [zaloDisplay, setZaloDisplay] = useState('');

  // Logs filter
  const [logPage, setLogPage] = useState(1);
  const [logStatus, setLogStatus] = useState('');

  const { data: config, isLoading } = useQuery({
    queryKey: ['zalo', 'config'],
    queryFn: zaloApi.getConfig,
    refetchInterval: 4000,
  });

  const { data: employees } = useQuery({
    queryKey: ['zalo', 'employees'],
    queryFn: zaloApi.listEmployees,
    refetchInterval: 4000,
  });

  const { data: logs } = useQuery({
    queryKey: ['zalo', 'logs', { logPage, logStatus }],
    queryFn: () => zaloApi.listLogs({ page: logPage, limit: 20, status: logStatus || undefined }),
  });

  const { data: digestPreview } = useQuery({
    queryKey: ['zalo', 'morning-digest-preview'],
    queryFn: zaloApi.previewMorningDigest,
  });

  const toggleDigestMut = useMutation({
    mutationFn: (enabled: boolean) => zaloApi.updateMorningDigestConfig({ enabled }),
    onSuccess: () => {
      setOkMsg('Đã cập nhật cấu hình Báo cáo tổng hợp buổi sáng 08:00.');
      qc.invalidateQueries({ queryKey: ['zalo', 'morning-digest-preview'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const triggerDigestMut = useMutation({
    mutationFn: zaloApi.triggerMorningDigest,
    onSuccess: (res) => {
      setErrMsg(null);
      setOkMsg(
        `Đã gửi Báo cáo tổng hợp buổi sáng (${res.dateVn}) tới ${res.sentCount ?? 0}/${res.totalRecipients ?? 0} tài khoản đã liên kết Zalo.`
      );
      qc.invalidateQueries({ queryKey: ['zalo'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  useEffect(() => {
    if (config) {
      setBotName(config.botName);
      setBotAccountName(config.botAccountName);
      setProviderMode(config.providerMode);
      setIsActive(config.isActive);
    }
  }, [config]);

  const saveConfigMut = useMutation({
    mutationFn: () =>
      zaloApi.updateConfig({
        botName,
        botAccountName,
        providerMode,
        isActive,
        ...(botToken.trim() ? { botToken: botToken.trim() } : {}),
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
      }),
    onSuccess: () => {
      setBotToken('');
      setWebhookSecret('');
      setErrMsg(null);
      setOkMsg('Đã lưu cấu hình Zalo Bot (Bot Token & Secret đã được mã hóa AES-256-GCM).');
      qc.invalidateQueries({ queryKey: ['zalo', 'config'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const verifyMut = useMutation({
    mutationFn: zaloApi.verifyBot,
    onSuccess: (res) => {
      setErrMsg(null);
      setOkMsg(`✅ Kết nối Zalo Bot thành công: ${res.bot.displayName} (@${res.bot.accountName}, ID: ${res.bot.id})`);
      qc.invalidateQueries({ queryKey: ['zalo', 'config'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const pollMut = useMutation({
    mutationFn: zaloApi.pollUpdates,
    onSuccess: (res) => {
      setErrMsg(null);
      if (!res.hasUpdate) {
        setOkMsg(res.message || 'Không có tin nhắn mới gửi tới Bot.');
      } else {
        setOkMsg(
          `Đã xử lý tin nhắn từ ${res.displayName ?? res.chatId} (chat_id: ${res.chatId}): "${res.text ?? ''}" → ${res.actionTaken}`
        );
        qc.invalidateQueries({ queryKey: ['zalo'] });
      }
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const setWebhookMut = useMutation({
    mutationFn: () => zaloApi.registerWebhook(webhookUrl, webhookRegSecret),
    onSuccess: () => {
      setErrMsg(null);
      setOkMsg(`Đã đăng ký Webhook HTTPS thành công: ${webhookUrl}`);
      qc.invalidateQueries({ queryKey: ['zalo', 'config'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const testSendMut = useMutation({
    mutationFn: () =>
      zaloApi.testSend({
        ...(testUserId ? { userId: Number(testUserId) } : {}),
        ...(directChatId.trim() ? { chatId: directChatId.trim() } : {}),
        message: testMessage,
      }),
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
        zaloUserId: zaloChatId,
        zaloDisplayName: zaloDisplay || linkTarget!.fullName,
        isFollowingOa: true,
      }),
    onSuccess: () => {
      setLinkTarget(null);
      setZaloChatId('');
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
            <Bot className="h-5 w-5 text-navy-800" />
            Tích hợp Zalo Bot ({config?.botName ?? 'Bot Safco Agent'})
          </h1>
          <p className="text-sm text-slate-500">
            Sử dụng trực tiếp Zalo Bot Platform HTTP API (<code>bot-api.zaloplatforms.com</code>) — không cần Zalo OA
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={config?.inviteUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary text-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Link mời Bot vào nhóm
          </a>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              config?.providerMode === 'LIVE'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {config?.providerMode ?? 'MOCK'} • {config?.linkedEmployeeCount ?? 0} NV đã liên kết
          </span>
        </div>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}
      {okMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {okMsg}
        </div>
      )}

      {/* Self-linking quick banner */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-900 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold">Cách nhân viên tự liên kết nhận thông báo Zalo (tự động 24/7):</div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              config?.pollerStatus?.isRunning
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                config?.pollerStatus?.isRunning ? 'animate-pulse bg-emerald-600' : 'bg-slate-500'
              }`}
            />
            {config?.pollerStatus?.isRunning
              ? `Đang lắng nghe realtime (đã nhận ${config.pollerStatus.processedCount} tin)`
              : 'Lắng nghe nền đang tạm dừng'}
          </span>
        </div>
        <p>
          Nhân viên mở chat với <strong>{config?.botName}</strong> (<code>@{config?.botAccountName}</code>) và nhắn{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold">/link SAF-0002</code> (hoặc mã NV / email
          của mình). Bot sẽ <strong>tự động trả lời xác nhận ngay trên Zalo</strong> và cập nhật danh sách tại đây sau vài giây.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'config' as const, label: 'Cấu hình Bot & Gửi thử' },
          {
            key: 'employees' as const,
            label: `Liên kết Nhân viên (${employees?.filter((e) => e.zaloLink).length ?? 0}/${employees?.length ?? 0})`,
          },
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
          {/* Bot Config Card */}
          <div className="card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Kết nối Zalo Bot</h2>
              <div className="flex gap-2">
                <button
                  onClick={() => verifyMut.mutate()}
                  disabled={verifyMut.isPending}
                  className="btn-secondary px-2.5 py-1 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${verifyMut.isPending ? 'animate-spin' : ''}`} />
                  Kiểm tra (getMe)
                </button>
                <button
                  onClick={() => pollMut.mutate()}
                  disabled={pollMut.isPending}
                  className="btn-secondary px-2.5 py-1 text-xs"
                >
                  <Radio className="h-3.5 w-3.5" />
                  Đồng bộ (getUpdates)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-field text-xs">Tên Bot hiển thị</label>
                <input value={botName} onChange={(e) => setBotName(e.target.value)} disabled={!isAdmin} className="input-field" />
              </div>
              <div>
                <label className="label-field text-xs">Handle Bot</label>
                <input
                  value={botAccountName}
                  onChange={(e) => setBotAccountName(e.target.value)}
                  disabled={!isAdmin}
                  className="input-field"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-field text-xs">Chế độ chạy</label>
                <select
                  value={providerMode}
                  onChange={(e) => setProviderMode(e.target.value as 'MOCK' | 'LIVE')}
                  disabled={!isAdmin}
                  className="input-field"
                >
                  <option value="LIVE">LIVE (Zalo Bot Platform thật)</option>
                  <option value="MOCK">MOCK (Mô phỏng kiểm thử)</option>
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
                  Bật gửi thông báo qua Zalo Bot
                </label>
              </div>
            </div>

            {isAdmin && (
              <>
                <div>
                  <label className="label-field text-xs">
                    Zalo Bot Token mới ({config?.hasBotToken ? 'đã lưu mã hóa AES-256-GCM' : 'chưa thiết lập'})
                  </label>
                  <input
                    type="password"
                    value={botToken}
                    onChange={(e) => setBotToken(e.target.value)}
                    placeholder="Để trống nếu giữ nguyên token hiện tại..."
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field text-xs">
                    Webhook Secret Token ({config?.hasWebhookSecret ? 'đã thiết lập' : 'chưa thiết lập'})
                  </label>
                  <input
                    type="password"
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    placeholder="8–256 ký tự (kiểm tra header X-Bot-Api-Secret-Token)"
                    className="input-field"
                  />
                </div>
                <button onClick={() => saveConfigMut.mutate()} disabled={saveConfigMut.isPending} className="btn-primary">
                  <Save className="h-4 w-4" />
                  Lưu cấu hình Bot
                </button>
              </>
            )}

            {/* Morning Digest 08:00 Control Panel */}
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-navy-900">
                    Báo cáo tổng hợp buổi sáng tự động (08:00 hằng ngày)
                  </div>
                  <div className="text-xs text-slate-500">
                    Gửi tóm tắt việc sắp hạn/quá hạn tới từng nhân sự &amp; bảng điều hành tới Tổng Giám Đốc
                  </div>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={digestPreview?.state.enabled ?? true}
                    onChange={(e) => toggleDigestMut.mutate(e.target.checked)}
                    disabled={toggleDigestMut.isPending}
                    className="h-4 w-4 accent-navy-700"
                  />
                  {digestPreview?.state.enabled ?? true ? 'Đang bật (08:00 VN)' : 'Đang tắt'}
                </label>
              </div>
              {digestPreview && (
                <div className="rounded-xl border border-leaf-200 bg-leaf-50/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Người nhận đã liên kết Zalo: <strong>{digestPreview.stats.linkedRecipientCount}</strong> • Quá hạn:{' '}
                      <strong className="text-rose-600">{digestPreview.stats.overdueCount}</strong> • Quá tải (&gt;10):{' '}
                      <strong className="text-amber-700">{digestPreview.stats.overloadedEmployeesCount}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => triggerDigestMut.mutate()}
                      disabled={triggerDigestMut.isPending}
                      className="btn-primary px-3 py-1 text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {triggerDigestMut.isPending ? 'Đang gửi...' : 'Gửi báo cáo sáng ngay'}
                    </button>
                  </div>
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2.5 font-sans text-[11px] text-slate-700">
                    {digestPreview.ceoSummaryPreview}
                  </pre>
                  {digestPreview.state.lastSentAt && (
                    <div className="text-[11px] text-slate-500">
                      Lần gửi gần nhất: {formatVnDateTime(digestPreview.state.lastSentAt)} ({digestPreview.state.lastSentCount}{' '}
                      tin thành công)
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Webhook registration for Production */}
            {isAdmin && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Webhook className="h-4 w-4 text-navy-700" />
                  Đăng ký Webhook HTTPS (Production)
                </div>
                <input
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://giaoviec.safco.vn/api/v1/webhooks/zalo"
                  className="input-field text-xs"
                />
                <div className="flex gap-2">
                  <input
                    value={webhookRegSecret}
                    onChange={(e) => setWebhookRegSecret(e.target.value)}
                    placeholder="Secret token (8-256 ký tự)"
                    className="input-field flex-1 text-xs"
                  />
                  <button
                    onClick={() => setWebhookMut.mutate()}
                    disabled={!webhookUrl || webhookRegSecret.length < 8 || setWebhookMut.isPending}
                    className="btn-secondary shrink-0 text-xs"
                  >
                    Đăng ký (setWebhook)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Test Send Card */}
          <div className="card p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Gửi thử tin nhắn Zalo Bot</h2>
            <div>
              <label className="label-field text-xs">Chọn nhân viên đã liên kết</label>
              <select
                value={testUserId}
                onChange={(e) => {
                  setTestUserId(e.target.value);
                  if (e.target.value) setDirectChatId('');
                }}
                className="input-field"
              >
                <option value="">-- Hoặc nhập trực tiếp chat_id bên dưới --</option>
                {employees?.map((e) => (
                  <option key={e.userId} value={e.userId}>
                    {e.employeeCode} — {e.fullName}{' '}
                    {e.zaloLink ? `(chat_id: ${e.zaloLink.zaloUserId})` : '(Chưa liên kết)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-field text-xs">Hoặc gửi thẳng tới Zalo chat_id (cá nhân / nhóm)</label>
              <input
                value={directChatId}
                onChange={(e) => {
                  setDirectChatId(e.target.value);
                  if (e.target.value) setTestUserId('');
                }}
                placeholder="VD: 6ede9afa66b88fe6d6a9"
                className="input-field font-mono text-xs"
              />
            </div>
            <div>
              <label className="label-field text-xs">Nội dung tin nhắn (tối đa 2000 ký tự)</label>
              <textarea
                rows={5}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="input-field"
              />
            </div>
            <button
              onClick={() => testSendMut.mutate()}
              disabled={(!testUserId && !directChatId.trim()) || !testMessage.trim() || testSendMut.isPending}
              className="btn-success"
            >
              <Send className="h-4 w-4" />
              Gửi tin nhắn qua {config?.providerMode ?? 'LIVE'}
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
                  <th className="px-4 py-3">Zalo chat_id</th>
                  <th className="px-4 py-3">Trạng thái nhận tin</th>
                  <th className="px-4 py-3">Tương tác gần nhất</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {employees?.map((emp) => (
                  <tr key={emp.userId}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{emp.fullName}</div>
                      <div className="text-xs text-slate-500">
                        {emp.employeeCode} • {emp.email}
                      </div>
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
                          {emp.zaloLink.isFollowingOa ? 'Đang bật' : 'Đang tắt'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatVnDateTime(emp.zaloLink?.lastUserInteractionAt)}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-2">
                          <button
                            onClick={() => {
                              setLinkTarget(emp);
                              setZaloChatId(emp.zaloLink?.zaloUserId ?? '');
                              setZaloDisplay(emp.zaloLink?.zaloDisplayName ?? emp.fullName);
                            }}
                            className="btn-secondary px-2.5 py-1 text-xs"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            {emp.zaloLink ? 'Sửa chat_id' : 'Liên kết'}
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
              <option value="SKIPPED">SKIPPED (Bỏ qua)</option>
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
                      <th className="px-4 py-3">Provider</th>
                      <th className="px-4 py-3">Người nhận / chat_id</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3">Mã tin / Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {logs.items.map((l) => (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatVnDateTime(l.createdAt)}</td>
                        <td className="px-4 py-2.5 font-semibold text-navy-800">{l.providerName}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{l.recipientUser.fullName}</div>
                          {l.recipientZaloUid && (
                            <div className="font-mono text-[10px] text-slate-400">{l.recipientZaloUid}</div>
                          )}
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
                          {l.errorMessage && (
                            <div className="text-rose-600">
                              {l.errorCode}: {l.errorMessage}
                            </div>
                          )}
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
        title={`Liên kết Zalo chat_id — ${linkTarget?.fullName ?? ''}`}
        onClose={() => setLinkTarget(null)}
      >
        <div className="space-y-4">
          <div>
            <label className="label-field">Zalo chat_id (cá nhân hoặc nhóm) *</label>
            <input
              value={zaloChatId}
              onChange={(e) => setZaloChatId(e.target.value)}
              placeholder="VD: 6ede9afa66b88fe6d6a9"
              className="input-field font-mono"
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
              disabled={linkMut.isPending || zaloChatId.trim().length < 3}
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
