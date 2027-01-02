import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  History,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { departmentsApi, handoversApi } from '../api/endpoints';
import { HierarchyBadge, PriorityBadge, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { HandoverReasonType, WorkloadStatus } from '../types';
import { extractApiError, formatVnDateTime } from '../utils/format';

const REASON_OPTIONS: Array<{ value: HandoverReasonType; label: string; hint: string }> = [
  { value: 'LEAVE', label: 'Nghỉ phép', hint: 'Nhân sự xin nghỉ phép ngắn/dài ngày' },
  { value: 'RESIGNED', label: 'Nghỉ việc / Bàn giao', hint: 'Nhân sự nghỉ việc cần bàn giao toàn bộ đầu việc' },
  { value: 'ABSENT', label: 'Vắng mặt / Công tác', hint: 'Nhân sự vắng mặt đột xuất hoặc đi công tác' },
  { value: 'OVERLOAD_REBALANCE', label: 'Điều phối giảm tải (Quá tải)', hint: 'San sẻ bớt công việc sang nhân sự đang ít việc hơn' },
  { value: 'OTHER', label: 'Lý do khác', hint: 'Điều chuyển nội bộ hoặc sắp xếp lại nhân sự' },
];

const WORKLOAD_BADGE: Record<WorkloadStatus, { label: string; cls: string; bar: string }> = {
  OVERLOADED: { label: 'Quá tải (>10 việc)', cls: 'bg-rose-100 text-rose-800 border-rose-300 font-bold', bar: 'bg-rose-600' },
  HIGH: { label: 'Tải cao (7–10 việc)', cls: 'bg-amber-100 text-amber-800 border-amber-300 font-semibold', bar: 'bg-amber-500' },
  NORMAL: { label: 'Bình thường (4–6)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', bar: 'bg-leaf-500' },
  LIGHT: { label: 'Tải nhẹ (≤3 việc)', cls: 'bg-sky-50 text-sky-700 border-sky-200', bar: 'bg-sky-500' },
};

export function WorkloadHandoverPage() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as 'workload' | 'handover' | 'history') || 'workload';
  const [activeTab, setActiveTab] = useState<'workload' | 'handover' | 'history'>(initialTab);
  const [deptFilter, setDeptFilter] = useState('');

  // Handover form state
  const [fromUserId, setFromUserId] = useState<string>(searchParams.get('from') || '');
  const [toUserId, setToUserId] = useState<string>(searchParams.get('to') || '');
  const [reasonType, setReasonType] = useState<HandoverReasonType>(
    (searchParams.get('reason') as HandoverReasonType) || 'LEAVE'
  );
  const [reasonNote, setReasonNote] = useState('');
  const [selectedTaskIds, setSelectedTaskIds] = useState<number[]>([]);
  const [selectedSubtaskIds, setSelectedSubtaskIds] = useState<number[]>([]);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // History filter state
  const [historySearch, setHistorySearch] = useState('');
  const [historyReason, setHistoryReason] = useState('');

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: departmentsApi.list,
  });

  const {
    data: workload,
    isLoading: workloadLoading,
    error: workloadError,
  } = useQuery({
    queryKey: ['workload', 'overview', deptFilter],
    queryFn: () => handoversApi.workloadOverview(deptFilter ? Number(deptFilter) : undefined),
    refetchInterval: 15000,
  });

  const { data: pendingWork, isLoading: pendingLoading } = useQuery({
    queryKey: ['handovers', 'pending', fromUserId],
    queryFn: () => handoversApi.getPendingWork(Number(fromUserId)),
    enabled: !!fromUserId,
  });

  const { data: history, isLoading: historyLoading } = useQuery({
    queryKey: ['handovers', 'history', historySearch, historyReason],
    queryFn: () =>
      handoversApi.listHistory({
        search: historySearch || undefined,
        reasonType: historyReason || undefined,
      }),
    enabled: activeTab === 'history',
  });

  // Auto-select all pending tasks when choosing a user to handover from
  useEffect(() => {
    if (pendingWork) {
      setSelectedTaskIds(pendingWork.tasks.map((t) => t.id));
      setSelectedSubtaskIds(pendingWork.subtasks.map((s) => s.id));
    } else {
      setSelectedTaskIds([]);
      setSelectedSubtaskIds([]);
    }
  }, [pendingWork]);

  useEffect(() => {
    const qFrom = searchParams.get('from');
    const qTo = searchParams.get('to');
    const qReason = searchParams.get('reason') as HandoverReasonType | null;
    if (qFrom) {
      setFromUserId(qFrom);
      if (qTo) setToUserId(qTo);
      if (qReason) setReasonType(qReason);
      setActiveTab('handover');
    }
  }, [searchParams]);

  const sortedReceivers = useMemo(() => {
    const emps = workload?.employees ?? [];
    return emps
      .filter((e) => String(e.userId) !== fromUserId)
      .sort((a, b) => a.totalIncomplete - b.totalIncomplete);
  }, [workload, fromUserId]);

  const selectedReceiverInfo = useMemo(
    () => workload?.employees.find((e) => String(e.userId) === toUserId),
    [workload, toUserId]
  );

  const handoverMut = useMutation({
    mutationFn: () =>
      handoversApi.create({
        fromUserId: Number(fromUserId),
        toUserId: Number(toUserId),
        reasonType,
        reasonNote: reasonNote.trim(),
        taskIds: selectedTaskIds,
        subtaskIds: selectedSubtaskIds,
        transferAll: false,
      }),
    onSuccess: (res) => {
      setActionErr(null);
      setSuccessMsg(
        `Đã chuyển giao thành công ${res.record.totalTransferred} công việc (${res.record.handoverCode}) từ ${res.record.fromUser.fullName} sang ${res.record.toUser.fullName}.${
          res.overloadWarning?.isOverloaded ? ` Lưu ý: ${res.overloadWarning.message}` : ''
        }`
      );
      setReasonNote('');
      qc.invalidateQueries({ queryKey: ['workload'] });
      qc.invalidateQueries({ queryKey: ['handovers'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['subtasks'] });
      qc.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setActionErr(extractApiError(e));
    },
  });

  const openQuickRebalance = (
    empId: number,
    suggestedToId?: number,
    defaultReason: HandoverReasonType = 'OVERLOAD_REBALANCE',
    defaultNote = ''
  ) => {
    setFromUserId(String(empId));
    setToUserId(suggestedToId ? String(suggestedToId) : '');
    setReasonType(defaultReason);
    if (defaultNote) setReasonNote(defaultNote);
    setSuccessMsg(null);
    setActionErr(null);
    setActiveTab('handover');
    setSearchParams({ tab: 'handover' });
  };

  const toggleTask = (id: number) => {
    setSelectedTaskIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSubtask = (id: number) => {
    setSelectedSubtaskIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const totalSelected = selectedTaskIds.length + selectedSubtaskIds.length;
  const maxBarScale = Math.max(12, workload?.summary.maxWorkload ?? 12);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Điều phối Tải &amp; Chuyển giao Công việc</h1>
          <p className="text-sm text-slate-500">
            Theo dõi cảnh báo quá tải nhân sự (&gt;10 công việc chưa hoàn thành) và bàn giao công việc khi nghỉ phép, nghỉ việc hoặc vắng mặt
          </p>
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="input-field w-full sm:w-64"
        >
          <option value="">Tất cả phòng ban trong phạm vi</option>
          {departments?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('workload')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'workload'
              ? 'bg-navy-800 text-white shadow-xs'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          <Activity className="h-4 w-4" />
          Cảnh báo quá tải
          {(workload?.summary.overloadedCount ?? 0) > 0 && (
            <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">
              {workload?.summary.overloadedCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('handover')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'handover'
              ? 'bg-navy-800 text-white shadow-xs'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          <ArrowLeftRight className="h-4 w-4" />
          Chuyển giao công việc
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'history'
              ? 'bg-navy-800 text-white shadow-xs'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          <History className="h-4 w-4" />
          Lịch sử chuyển giao
        </button>
      </div>

      {/* TAB 1: WORKLOAD & OVERLOAD ALERTS */}
      {activeTab === 'workload' && (
        <div className="space-y-6">
          {workloadLoading ? (
            <LoadingState label="Đang phân tích khối lượng công việc nhân sự..." />
          ) : workloadError || !workload ? (
            <ErrorAlert message={extractApiError(workloadError)} />
          ) : (
            <>
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="card p-4 border-rose-200 bg-rose-50/40">
                  <div className="text-xs font-medium text-rose-700">Nhân sự quá tải (&gt;{workload.threshold} việc)</div>
                  <div className="mt-1 text-2xl font-bold text-rose-700">{workload.summary.overloadedCount}</div>
                  <div className="mt-0.5 text-[11px] text-rose-600">Cần điều phối giảm tải ngay</div>
                </div>
                <div className="card p-4 border-amber-200 bg-amber-50/40">
                  <div className="text-xs font-medium text-amber-800">Tải cao (7 – {workload.threshold} việc)</div>
                  <div className="mt-1 text-2xl font-bold text-amber-800">{workload.summary.highLoadCount}</div>
                  <div className="mt-0.5 text-[11px] text-amber-700">Cần theo dõi trước khi giao thêm</div>
                </div>
                <div className="card p-4 border-sky-200 bg-sky-50/40">
                  <div className="text-xs font-medium text-sky-800">Tải nhẹ (≤{workload.lightThreshold} việc)</div>
                  <div className="mt-1 text-2xl font-bold text-sky-800">{workload.summary.lightLoadCount}</div>
                  <div className="mt-0.5 text-[11px] text-sky-700">Sẵn sàng nhận điều phối thêm</div>
                </div>
                <div className="card p-4">
                  <div className="text-xs font-medium text-slate-500">Trung bình / Nhân sự</div>
                  <div className="mt-1 text-2xl font-bold text-navy-900">{workload.summary.avgWorkload} việc</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Cao nhất: {workload.summary.maxWorkload} • Thấp nhất: {workload.summary.minWorkload}
                  </div>
                </div>
              </div>

              {/* Active Overload Alerts */}
              {workload.alerts.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-rose-700">
                    <AlertTriangle className="h-5 w-5" />
                    Cảnh báo quá tải cần điều phối ({workload.alerts.length} nhân sự)
                  </div>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {workload.alerts.map((alert) => (
                      <div
                        key={alert.employee.userId}
                        className="rounded-xl border-2 border-rose-300 bg-rose-50/60 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">{alert.employee.fullName}</span>
                              <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white">
                                {alert.employee.totalIncomplete} việc chưa xong
                              </span>
                            </div>
                            <div className="mt-0.5 text-xs text-slate-600">
                              {alert.employee.employeeCode} • {alert.employee.departmentName}
                              {alert.employee.overdueCount > 0 && (
                                <span className="ml-2 font-semibold text-rose-700">
                                  ({alert.employee.overdueCount} quá hạn)
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              openQuickRebalance(
                                alert.employee.userId,
                                alert.suggestedReceivers[0]?.userId,
                                'OVERLOAD_REBALANCE',
                                `Điều phối giảm tải từ ${alert.employee.fullName} (${alert.employee.totalIncomplete} việc chưa hoàn thành)`
                              )
                            }
                            className="btn-danger shrink-0 px-3 py-1.5 text-xs"
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                            Điều phối ngay
                          </button>
                        </div>

                        <p className="text-xs leading-relaxed text-rose-900">{alert.message}</p>

                        {alert.suggestedReceivers.length > 0 && (
                          <div className="rounded-lg border border-rose-200 bg-white p-2.5">
                            <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                              Gợi ý nhân sự đang ít việc có thể nhận san sẻ:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {alert.suggestedReceivers.map((r) => (
                                <button
                                  key={r.userId}
                                  type="button"
                                  onClick={() =>
                                    openQuickRebalance(
                                      alert.employee.userId,
                                      r.userId,
                                      'OVERLOAD_REBALANCE',
                                      `San sẻ bớt công việc từ ${alert.employee.fullName} (${alert.employee.totalIncomplete} việc) sang ${r.fullName} (${r.totalIncomplete} việc)`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-900 transition hover:bg-sky-100"
                                >
                                  <span>{r.fullName}</span>
                                  <span className="font-bold text-sky-700">({r.totalIncomplete} việc)</span>
                                  {r.sameDepartment && (
                                    <span className="rounded bg-white px-1 text-[10px] text-navy-700">Cùng phòng</span>
                                  )}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                  <span>
                    Khối lượng công việc hiện tại đang ổn định — chưa có nhân sự nào vượt ngưỡng quá tải (&gt;
                    {workload.threshold} công việc chưa hoàn thành).
                  </span>
                </div>
              )}

              {/* Full Employee Workload Distribution Table */}
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-navy-700" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Bảng phân bổ khối lượng công việc ({workload.employees.length} nhân sự)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Sắp xếp từ nhiều việc → ít việc</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Nhân sự</th>
                        <th className="px-4 py-3">Phòng ban</th>
                        <th className="px-4 py-3">Chưa hoàn thành</th>
                        <th className="px-4 py-3 w-56">Biểu đồ tải (Ngưỡng &gt;{workload.threshold})</th>
                        <th className="px-4 py-3">Mức tải</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {workload.employees.map((emp) => {
                        const badge = WORKLOAD_BADGE[emp.status];
                        const pct = Math.min(100, Math.round((emp.totalIncomplete / maxBarScale) * 100));
                        return (
                          <tr
                            key={emp.userId}
                            className={emp.status === 'OVERLOADED' ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50'}
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900">{emp.fullName}</span>
                                <HierarchyBadge level={emp.hierarchyLevel} />
                              </div>
                              <div className="text-xs text-slate-500">
                                {emp.employeeCode} • {emp.jobTitle ?? 'Nhân viên'}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-700">{emp.departmentName}</td>
                            <td className="px-4 py-3 text-xs">
                              <div className="font-bold text-slate-900">{emp.totalIncomplete} việc</div>
                              <div className="text-[11px] text-slate-500">
                                {emp.incompleteParentTasks} chính • {emp.incompleteSubtasks} việc con
                                {emp.collaboratorTasks > 0 ? ` • ${emp.collaboratorTasks} phối hợp` : ''}
                                {emp.overdueCount > 0 && (
                                  <span className="ml-1 font-semibold text-rose-600">({emp.overdueCount} trễ)</span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full transition-all ${badge.bar}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                disabled={emp.totalIncomplete + emp.collaboratorTasks === 0}
                                onClick={() =>
                                  openQuickRebalance(
                                    emp.userId,
                                    undefined,
                                    emp.status === 'OVERLOADED' ? 'OVERLOAD_REBALANCE' : 'LEAVE'
                                  )
                                }
                                className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-40"
                              >
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                                Chuyển giao
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: TASK HANDOVER WIZARD */}
      {activeTab === 'handover' && (
        <div className="space-y-5">
          {actionErr && <ErrorAlert message={actionErr} />}
          {successMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold">Chuyển giao công việc thành công!</div>
                <p className="mt-0.5 text-xs">{successMsg}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            {/* Left 2 cols: Source, Destination, Reason */}
            <div className="card p-5 space-y-4 lg:col-span-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <ArrowLeftRight className="h-4 w-4 text-navy-700" />
                Thông tin bàn giao công việc
              </h2>

              <div>
                <label className="label-field">1. Nhân sự cần bàn giao (nghỉ phép / nghỉ việc / quá tải) *</label>
                <select
                  value={fromUserId}
                  onChange={(e) => {
                    setFromUserId(e.target.value);
                    if (e.target.value === toUserId) setToUserId('');
                    setSuccessMsg(null);
                    setActionErr(null);
                  }}
                  className="input-field"
                >
                  <option value="">-- Chọn nhân sự cần chuyển việc đi --</option>
                  {(workload?.employees ?? []).map((emp) => (
                    <option key={emp.userId} value={emp.userId}>
                      {emp.fullName} ({emp.employeeCode}) — {emp.totalIncomplete} việc chưa xong
                      {emp.status === 'OVERLOADED' ? ' [QUÁ TẢI]' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-field">2. Nhân sự tiếp nhận bàn giao (xếp từ ít việc → nhiều việc) *</label>
                <select
                  value={toUserId}
                  onChange={(e) => setToUserId(e.target.value)}
                  className="input-field"
                >
                  <option value="">-- Chọn người nhận bàn giao --</option>
                  {sortedReceivers.map((emp) => (
                    <option key={emp.userId} value={emp.userId}>
                      {emp.fullName} — {emp.totalIncomplete} việc ({emp.departmentName})
                      {emp.status === 'LIGHT'
                        ? ' • Tải nhẹ'
                        : emp.status === 'OVERLOADED'
                        ? ' • QUÁ TẢI!'
                        : ''}
                    </option>
                  ))}
                </select>

                {selectedReceiverInfo &&
                  selectedReceiverInfo.totalIncomplete + totalSelected > (workload?.threshold ?? 10) && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        Cảnh báo: <strong>{selectedReceiverInfo.fullName}</strong> đang có{' '}
                        <strong>{selectedReceiverInfo.totalIncomplete}</strong> việc. Sau khi nhận thêm{' '}
                        <strong>{totalSelected}</strong> việc sẽ thành{' '}
                        <strong>{selectedReceiverInfo.totalIncomplete + totalSelected} việc</strong> (vượt ngưỡng quá
                        tải {workload?.threshold ?? 10}). Nên cân nhắc chia sang nhân sự tải nhẹ hơn!
                      </span>
                    </div>
                  )}
              </div>

              <div>
                <label className="label-field">3. Lý do chuyển giao *</label>
                <select
                  value={reasonType}
                  onChange={(e) => setReasonType(e.target.value as HandoverReasonType)}
                  className="input-field"
                >
                  {REASON_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label} — {r.hint}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-field">4. Ghi chú chi tiết bàn giao *</label>
                <textarea
                  rows={3}
                  value={reasonNote}
                  onChange={(e) => setReasonNote(e.target.value)}
                  placeholder="Ví dụ: Nghỉ phép năm từ 03/01 đến 06/01, bàn giao xử lý tiếp các đơn hàng và báo cáo tuần..."
                  className="input-field"
                />
              </div>

              <button
                type="button"
                disabled={
                  handoverMut.isPending ||
                  !fromUserId ||
                  !toUserId ||
                  totalSelected === 0 ||
                  reasonNote.trim().length < 3
                }
                onClick={() => handoverMut.mutate()}
                className="btn-primary w-full py-2.5"
              >
                <UserCheck className="h-4 w-4" />
                {handoverMut.isPending
                  ? 'Đang chuyển giao...'
                  : `Xác nhận chuyển giao (${totalSelected} công việc)`}
              </button>
            </div>

            {/* Right 3 cols: Selectable list of incomplete tasks & subtasks */}
            <div className="card p-5 space-y-4 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Danh sách công việc chưa hoàn thành ({pendingWork?.totalIncomplete ?? 0})
                </h2>
                {pendingWork && pendingWork.totalIncomplete > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTaskIds(pendingWork.tasks.map((t) => t.id));
                        setSelectedSubtaskIds(pendingWork.subtasks.map((s) => s.id));
                      }}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTaskIds([]);
                        setSelectedSubtaskIds([]);
                      }}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      Bỏ chọn hết
                    </button>
                  </div>
                )}
              </div>

              {!fromUserId ? (
                <EmptyState
                  title="Chưa chọn nhân sự bàn giao"
                  description="Chọn nhân sự ở cột bên trái để xem toàn bộ công việc chưa hoàn thành cần chuyển giao."
                />
              ) : pendingLoading ? (
                <LoadingState label="Đang tải danh sách công việc chưa hoàn thành..." />
              ) : !pendingWork || pendingWork.totalIncomplete === 0 ? (
                <EmptyState
                  title="Nhân sự này không còn công việc nào dang dở"
                  description="Tất cả công việc được giao đã hoàn thành hoặc đã hủy."
                />
              ) : (
                <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1">
                  {pendingWork.tasks.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold uppercase text-slate-500">
                        Công việc chính / Phối hợp ({pendingWork.tasks.length})
                      </div>
                      {pendingWork.tasks.map((t) => {
                        const checked = selectedTaskIds.includes(t.id);
                        return (
                          <label
                            key={t.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                              checked ? 'border-navy-500 bg-navy-50/50' : 'border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTask(t.id)}
                              className="mt-1 h-4 w-4 accent-navy-700"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs text-slate-500">{t.taskCode}</span>
                                <span className="font-semibold text-sm text-slate-900">{t.title}</span>
                                <StatusBadge status={t.status} />
                                <PriorityBadge priority={t.priority} />
                                {t.role === 'COLLABORATOR' && (
                                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                                    Phối hợp
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-xs text-slate-500">
                                Tiến độ: {t.progressPercent}% • Hạn: {formatVnDateTime(t.currentDeadline)}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {pendingWork.subtasks.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold uppercase text-slate-500">
                        Công việc con ({pendingWork.subtasks.length})
                      </div>
                      {pendingWork.subtasks.map((s) => {
                        const checked = selectedSubtaskIds.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                              checked ? 'border-leaf-500 bg-leaf-50/50' : 'border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSubtask(s.id)}
                              className="mt-1 h-4 w-4 accent-navy-700"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs text-slate-500">{s.subtaskCode}</span>
                                <span className="font-semibold text-sm text-slate-900">{s.title}</span>
                                <StatusBadge status={s.status} />
                              </div>
                              <div className="mt-1 text-xs text-slate-500">
                                Thuộc {s.parentTask.taskCode} • Tiến độ: {s.progressPercent}% • Hạn:{' '}
                                {formatVnDateTime(s.currentDeadline)}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: HANDOVER HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Tìm mã bàn giao, tên nhân sự, mã công việc..."
                className="input-field pl-9"
              />
            </div>
            <select
              value={historyReason}
              onChange={(e) => setHistoryReason(e.target.value)}
              className="input-field"
            >
              <option value="">Tất cả lý do chuyển giao</option>
              {REASON_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          {historyLoading ? (
            <LoadingState label="Đang tải lịch sử chuyển giao..." />
          ) : !history || history.length === 0 ? (
            <EmptyState
              title="Chưa có lịch sử chuyển giao nào"
              description="Các đợt bàn giao công việc khi nhân sự nghỉ phép, nghỉ việc hoặc điều phối tải sẽ được lưu đầy đủ tại đây."
            />
          ) : (
            <div className="space-y-3">
              {history.map((rec) => (
                <div key={rec.id} className="card p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-navy-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                        {rec.handoverCode}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                        {rec.reasonLabel}
                      </span>
                      <span className="rounded-full bg-leaf-50 px-2.5 py-0.5 text-xs font-semibold text-leaf-700">
                        {rec.totalTransferred} công việc
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      {formatVnDateTime(rec.createdAt)} • Thực hiện: <strong>{rec.performedBy.fullName}</strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{rec.fromUser.fullName}</span>
                    <span className="text-xs text-slate-500">({rec.fromUser.departmentName})</span>
                    <ArrowRight className="h-4 w-4 text-navy-600" />
                    <span className="font-semibold text-navy-800">{rec.toUser.fullName}</span>
                    <span className="text-xs text-slate-500">({rec.toUser.departmentName})</span>
                  </div>

                  <p className="text-xs text-slate-700">
                    <span className="font-semibold">Ghi chú:</span> {rec.reasonNote}
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rec.transferredTasks.map((t) => (
                      <Link
                        key={`t-${t.id}`}
                        to={`/tasks/${t.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-navy-800 hover:border-navy-400 hover:bg-navy-50"
                      >
                        <span className="font-mono font-semibold">{t.taskCode}</span>
                        <span className="max-w-[200px] truncate">{t.title}</span>
                      </Link>
                    ))}
                    {rec.transferredSubtasks.map((s) => (
                      <Link
                        key={`s-${s.id}`}
                        to={`/tasks/${s.parentTaskId}`}
                        className="inline-flex items-center gap-1 rounded-md border border-leaf-200 bg-leaf-50/50 px-2 py-0.5 text-xs text-navy-800 hover:bg-leaf-100"
                      >
                        <span className="font-mono font-semibold">{s.subtaskCode}</span>
                        <span className="max-w-[200px] truncate">{s.title}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
