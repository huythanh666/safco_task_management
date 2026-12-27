import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { tasksApi } from '../api/endpoints';
import { ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { TaskItem } from '../types';
import { extractApiError } from '../utils/format';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function CalendarPage() {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const { data: tasks, isLoading, error } = useQuery({
    queryKey: ['tasks', 'calendar', year, month],
    queryFn: () =>
      tasksApi.calendar({
        fromDate: new Date(year, month, 1, 0, 0, 0).toISOString(),
        toDate: new Date(year, month + 1, 0, 23, 59, 59).toISOString(),
      }),
  });

  // Build calendar grid starting Monday
  const startOffset = (firstDay.getDay() + 6) % 7;
  const totalDays = lastDay.getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: startOffset }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const tasksByDay = new Map<number, TaskItem[]>();
  tasks?.forEach((t) => {
    const vn = new Date(new Date(t.currentDeadline).getTime() + 7 * 3600 * 1000);
    if (vn.getUTCFullYear() === year && vn.getUTCMonth() === month) {
      const day = vn.getUTCDate();
      const arr = tasksByDay.get(day) ?? [];
      arr.push(t);
      tasksByDay.set(day, arr);
    }
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Lịch Công việc & Deadline</h1>
          <p className="text-sm text-slate-500">Hiển thị hạn hoàn thành công việc theo tháng (giờ Việt Nam)</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            className="btn-secondary px-2.5 py-1.5"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-36 text-center text-sm font-semibold text-slate-900">
            Tháng {month + 1} / {year}
          </span>
          <button
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            className="btn-secondary px-2.5 py-1.5"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : (
        <div className="card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-600">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2.5">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
            {cells.map((day, idx) => {
              const dayTasks = day ? tasksByDay.get(day) ?? [] : [];
              return (
                <div key={idx} className={`min-h-28 p-2 ${day ? 'bg-white' : 'bg-slate-50/70'}`}>
                  {day && (
                    <>
                      <div className="mb-1 text-xs font-semibold text-slate-700">{day}</div>
                      <div className="space-y-1">
                        {dayTasks.slice(0, 3).map((t) => (
                          <Link
                            key={t.id}
                            to={`/tasks/${t.id}`}
                            className={`block truncate rounded px-1.5 py-1 text-[11px] font-medium ${
                              t.isOverdue
                                ? 'bg-rose-100 text-rose-800'
                                : t.status === 'COMPLETED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-navy-50 text-navy-900 hover:bg-navy-100'
                            }`}
                            title={`${t.taskCode} - ${t.title}`}
                          >
                            {t.taskCode}: {t.title}
                          </Link>
                        ))}
                        {dayTasks.length > 3 && (
                          <div className="text-[10px] font-medium text-slate-500">
                            +{dayTasks.length - 3} việc khác
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
