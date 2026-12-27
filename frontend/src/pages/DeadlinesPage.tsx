import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CheckCircle, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { approvalsApi, deadlinesApi } from '../api/endpoints';
import { OverdueBadge, PriorityBadge, ProgressBar, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { TaskItem } from '../types';
import { extractApiError, formatVnDateTime } from '../utils/format';

type TabKey =
  | 'overdue'
  | 'dueToday'
  | 'dueWithin24h'
  | 'dueWithin3Days'
  | 'awaitingAcceptance'
  | 'awaitingApproval'
  | 'atRisk'
  | 'extensions';

export function DeadlinesPage() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>('overdue');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data: dash, isLoading, error } = useQuery({
    queryKey: ['deadlines', 'dashboard'],
    queryFn: deadlinesApi.dashboard,
  });

  const { data: pendingApprovals } = useQuery({
    queryKey: ['approvals', 'pending'],
    queryFn: () => approvalsApi.list({ status: 'PENDING', scope: 'to_review' }),
  });

  const approveExtMut = useMutation({
    mutationFn: (id: number) => approvalsApi.approve(id, 'Đồng ý gia hạn'),
    onSuccess: () => {
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['deadlines'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const rejectExtMut = useMutation({
    mutationFn: (id: number) => approvalsApi.reject(id, 'Không duyệt gia hạn — đề nghị giữ nguyên tiến độ'),
    onSuccess: () => {
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['approvals'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  if (isLoading) return <LoadingState />;
  if (error || !dash) return <ErrorAlert message={extractApiError(error)} />;

  const tabs: Array<{ key: TabKey; label: string; count: number; badgeColor: string }> = [
    { key: 'overdue', label: 'Quá hạn', count: dash.summary.overdue, badgeColor: 'bg-rose-100 text-rose-700' },
    { key: 'dueToday', label: 'Hôm nay', count: dash.summary.dueToday, badgeColor: 'bg-amber-100 text-amber-800' },
    { key: 'dueWithin24h', label: 'Trong 24h', count: dash.summary.dueWithin24h, badgeColor: 'bg-orange-100 text-orange-800' },
    { key: 'dueWithin3Days', label: 'Trong 3 ngày', count: dash.summary.dueWithin3Days, badgeColor: 'bg-blue-100 text-blue-800' },
    { key: 'awaitingAcceptance', label: 'Chờ tiếp nhận', count: dash.summary.awaitingAcceptance, badgeColor: 'bg-slate-200 text-slate-700' },
    { key: 'awaitingApproval', label: 'Chờ phê duyệt', count: dash.summary.awaitingApproval, badgeColor: 'bg-indigo-100 text-indigo-800' },
    { key: 'atRisk', label: 'Nguy cơ trễ', count: dash.summary.atRisk, badgeColor: 'bg-rose-50 text-rose-700' },
    { key: 'extensions', label: 'Duyệt gia hạn', count: pendingApprovals?.length ?? 0, badgeColor: 'bg-purple-100 text-purple-800' },
  ];

  const listForTab: TaskItem[] = activeTab === 'extensions' ? [] : dash[activeTab];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <AlarmClock className="h-5 w-5 text-navy-800" />
          Quản lý Deadline & Phê duyệt Gia hạn
        </h1>
        <p className="text-sm text-slate-500">
          Theo dõi 7 nhóm cảnh báo tiến độ theo múi giờ Asia/Ho_Chi_Minh và xử lý yêu cầu gia hạn
        </p>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}

      {/* 8-tab switcher */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              activeTab === t.key
                ? 'border-navy-800 bg-navy-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>{t.label}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                activeTab === t.key ? 'bg-white/20 text-white' : t.badgeColor
              }`}
            >
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {activeTab === 'extensions' ? (
        !pendingApprovals?.length ? (
          <EmptyState title="Không có yêu cầu gia hạn nào chờ bạn duyệt" />
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((a) => (
              <div key={a.id} className="card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-navy-800">
                      {a.subtask?.subtaskCode ?? a.task?.taskCode}
                    </span>
                    <Link to={`/tasks/${a.taskId}`} className="font-semibold text-slate-900 hover:underline">
                      {a.subtask?.title ?? a.task?.title}
                    </Link>
                  </div>
                  <div className="text-xs text-slate-600">
                    Người gửi: <span className="font-medium">{a.requester.fullName}</span> • Hạn cũ:{' '}
                    {formatVnDateTime(a.previousDeadline)} → Xin dời đến:{' '}
                    <span className="font-semibold text-navy-900">{formatVnDateTime(a.requestedDeadline)}</span>
                  </div>
                  <div className="text-xs text-slate-500">Lý do: {a.reason}</div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    onClick={() => approveExtMut.mutate(a.id)}
                    disabled={approveExtMut.isPending}
                    className="btn-success px-3 py-1.5 text-xs"
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    Duyệt gia hạn
                  </button>
                  <button
                    onClick={() => rejectExtMut.mutate(a.id)}
                    disabled={rejectExtMut.isPending}
                    className="btn-danger px-3 py-1.5 text-xs"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Từ chối
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : listForTab.length === 0 ? (
        <EmptyState title="Không có công việc nào trong nhóm này" />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Công việc</th>
                  <th className="px-4 py-3">Phụ trách</th>
                  <th className="px-4 py-3">Ưu tiên</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Tiến độ</th>
                  <th className="px-4 py-3">Hạn hiện tại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {listForTab.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/tasks/${t.id}`} className="font-semibold text-navy-900 hover:underline">
                        <span className="mr-2 font-mono text-xs text-slate-500">{t.taskCode}</span>
                        {t.title}
                      </Link>
                      <div className="mt-1">
                        <OverdueBadge isOverdue={t.isOverdue} isAtRisk={t.isAtRisk} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <div className="font-medium">{t.mainAssignee.fullName}</div>
                      <div className="text-slate-500">{t.assignedDepartment?.name ?? 'Cá nhân'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="w-36 px-4 py-3">
                      <ProgressBar value={t.progressPercent} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-slate-700">
                      {formatVnDateTime(t.currentDeadline)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
