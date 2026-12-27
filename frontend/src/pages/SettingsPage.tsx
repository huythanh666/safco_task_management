import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, CalendarDays, Plus, Save, Settings, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { deadlinesApi, settingsApi } from '../api/endpoints';
import { ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { extractApiError, formatVnDate } from '../utils/format';

export function SettingsPage() {
  const qc = useQueryClient();
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const [assignedImmediate, setAssignedImmediate] = useState(true);
  const [unacceptedHours, setUnacceptedHours] = useState(2);
  const [beforeHoursText, setBeforeHoursText] = useState('24, 3');
  const [atDeadline, setAtDeadline] = useState(true);
  const [overdueDaysText, setOverdueDaysText] = useState('1, 3');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: settingsApi.list,
  });

  const { data: reminderSchedule } = useQuery({
    queryKey: ['settings', 'reminders'],
    queryFn: deadlinesApi.getReminderSchedule,
  });

  useEffect(() => {
    if (reminderSchedule) {
      setAssignedImmediate(reminderSchedule.assignedImmediate);
      setUnacceptedHours(reminderSchedule.unacceptedWorkingHours);
      setBeforeHoursText(reminderSchedule.beforeDeadlineHours.join(', '));
      setAtDeadline(reminderSchedule.atDeadline);
      setOverdueDaysText(reminderSchedule.overdueDays.join(', '));
    }
  }, [reminderSchedule]);

  const { data: holidays } = useQuery({
    queryKey: ['holidays'],
    queryFn: deadlinesApi.listHolidays,
  });

  const saveReminderMut = useMutation({
    mutationFn: () => {
      const beforeDeadlineHours = beforeHoursText
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      const overdueDays = overdueDaysText
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      return deadlinesApi.updateReminderSchedule({
        assignedImmediate,
        unacceptedWorkingHours: unacceptedHours,
        beforeDeadlineHours,
        atDeadline,
        overdueDays,
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setOkMsg('Đã lưu cấu hình lịch nhắc tự động (áp dụng cho công việc mới và gia hạn).');
      qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const addHolidayMut = useMutation({
    mutationFn: () =>
      deadlinesApi.createHoliday({
        holidayDate,
        name: holidayName,
        isRecurring: false,
      }),
    onSuccess: () => {
      setHolidayDate('');
      setHolidayName('');
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['holidays'] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const delHolidayMut = useMutation({
    mutationFn: (id: number) => deadlinesApi.deleteHoliday(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['holidays'] }),
  });

  if (isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Settings className="h-5 w-5 text-navy-800" />
          Cấu hình Hệ thống
        </h1>
        <p className="text-sm text-slate-500">Giờ hành chính, lịch nhắc deadline, giới hạn tệp và danh mục ngày nghỉ lễ</p>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}
      {okMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {okMsg}
        </div>
      )}

      {/* Configurable Reminder Schedule Editor */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BellRing className="h-5 w-5 text-navy-800" />
          <h2 className="text-base font-semibold text-slate-900">
            Cấu hình Lịch nhắc Deadline tự động (BullMQ / Redis)
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
            <input
              type="checkbox"
              checked={assignedImmediate}
              onChange={(e) => setAssignedImmediate(e.target.checked)}
            />
            Nhắc ngay khi giao việc
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
            <input
              type="checkbox"
              checked={atDeadline}
              onChange={(e) => setAtDeadline(e.target.checked)}
            />
            Nhắc đúng mốc Deadline
          </label>
          <div>
            <label className="label-field text-xs">Nhắc nếu chưa tiếp nhận sau (giờ làm việc)</label>
            <input
              type="number"
              min={0}
              max={72}
              value={unacceptedHours}
              onChange={(e) => setUnacceptedHours(Number(e.target.value))}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field text-xs">Nhắc trước hạn (giờ, cách nhau dấu phẩy)</label>
            <input
              value={beforeHoursText}
              onChange={(e) => setBeforeHoursText(e.target.value)}
              placeholder="24, 3"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field text-xs">Nhắc khi quá hạn (ngày, cách nhau dấu phẩy)</label>
            <input
              value={overdueDaysText}
              onChange={(e) => setOverdueDaysText(e.target.value)}
              placeholder="1, 3"
              className="input-field"
            />
          </div>
          <div className="flex items-end">
            <button
              onClick={() => saveReminderMut.mutate()}
              disabled={saveReminderMut.isPending}
              className="btn-primary w-full"
            >
              <Save className="h-4 w-4" />
              Lưu lịch nhắc
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {settings?.map((s) => (
          <div key={s.id} className="card p-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-navy-800">{s.settingKey}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                {s.category}
              </span>
            </div>
            <p className="text-xs text-slate-500">{s.description}</p>
            <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] text-emerald-300">
              {JSON.stringify(s.settingValue, null, 2)}
            </pre>
          </div>
        ))}
      </div>

      <div className="card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-navy-800" />
          <h2 className="text-base font-semibold text-slate-900">Danh mục Ngày nghỉ lễ (tính giờ hành chính)</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="date"
            value={holidayDate}
            onChange={(e) => setHolidayDate(e.target.value)}
            className="input-field"
          />
          <input
            value={holidayName}
            onChange={(e) => setHolidayName(e.target.value)}
            placeholder="Tên ngày lễ (VD: Nghỉ Tết Âm lịch)"
            className="input-field"
          />
          <button
            onClick={() => addHolidayMut.mutate()}
            disabled={!holidayDate || !holidayName || addHolidayMut.isPending}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Thêm ngày lễ
          </button>
        </div>

        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {holidays?.map((h) => (
            <div key={h.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <div>
                <span className="mr-3 font-mono text-xs font-semibold text-navy-800">
                  {formatVnDate(h.holidayDate)}
                </span>
                <span className="text-slate-800">{h.name}</span>
              </div>
              <button
                onClick={() => delHolidayMut.mutate(h.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
