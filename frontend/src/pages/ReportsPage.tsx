import { useQuery } from '@tanstack/react-query';
import { BarChart3, FileSpreadsheet, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { departmentsApi, reportsApi } from '../api/endpoints';
import { EmptyState, ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { TaskPriority, TaskStatus } from '../types';
import { extractApiError, PRIORITY_LABELS, STATUS_LABELS } from '../utils/format';

function computeKpiRating(total: number, completed: number, onTime: number, overdue: number, declines: number): string {
  if (total === 0) return 'Chưa có dữ liệu';
  const rate = completed > 0 ? Math.round((onTime / completed) * 100) : 0;
  if (overdue === 0 && declines < 3 && rate >= 90 && completed >= 1) return 'Xuất sắc (A)';
  if (overdue <= 1 && declines < 3 && rate >= 75) return 'Tốt (B)';
  if (overdue <= 2 && declines < 3) return 'Đạt (C)';
  return 'Cần cải thiện (D)';
}

export function ReportsPage() {
  const [monthFilter, setMonthFilter] = useState(''); // YYYY-MM or '' (all)
  const [departmentId, setDepartmentId] = useState('');
  const [priority, setPriority] = useState('');
  const [status, setStatus] = useState('');

  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });

  const dateRange = useMemo(() => {
    if (!monthFilter) return { fromDate: undefined, toDate: undefined };
    const [y, m] = monthFilter.split('-').map(Number);
    if (!y || !m) return { fromDate: undefined, toDate: undefined };
    const from = new Date(Date.UTC(y, m - 1, 1, -7, 0, 0));
    const to = new Date(Date.UTC(y, m, 0, 16, 59, 59, 999));
    return { fromDate: from.toISOString(), toDate: to.toISOString() };
  }, [monthFilter]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'performance', { monthFilter, departmentId, priority, status }],
    queryFn: () =>
      reportsApi.performance({
        fromDate: dateRange.fromDate,
        toDate: dateRange.toDate,
        departmentId: departmentId ? Number(departmentId) : undefined,
        priority: priority || undefined,
        status: status || undefined,
      }),
  });

  const selectedDeptName = useMemo(() => {
    if (!departmentId) return 'Toàn công ty';
    return departments?.find((d) => String(d.id) === departmentId)?.name ?? 'Phòng ban';
  }, [departmentId, departments]);

  const periodLabel = monthFilter
    ? `Tháng ${monthFilter.split('-')[1]}/${monthFilter.split('-')[0]}`
    : 'Toàn thời gian';

  const handleExportExcel = async () => {
    if (!data) return;
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();

    // Sheet 1: Tổng quan KPI
    const summaryRows = [
      ['CÔNG TY CỔ PHẦN THỰC PHẨM SAFCO — BÁO CÁO HIỆU SUẤT & KPI GIAO VIỆC'],
      [`Kỳ báo cáo: ${periodLabel}`, `Phạm vi: ${selectedDeptName}`, `Ngày xuất: ${new Date().toLocaleString('vi-VN')}`],
      [],
      ['Chỉ tiêu tổng hợp', 'Giá trị'],
      ['Tổng số công việc', data.summary.totalTasks],
      ['Số công việc đã hoàn thành', data.summary.completedTasks],
      ['Tỷ lệ hoàn thành đúng hạn (%)', `${data.summary.onTimeCompletionRate}%`],
      ['Tỷ lệ hoàn thành trễ hạn (%)', `${data.summary.overdueCompletionRate}%`],
      ['Thời gian hoàn thành trung bình (giờ)', data.summary.avgCompletionHours],
      ['Tổng lượt xin gia hạn', data.summary.totalExtensions],
      ['Lượt gia hạn đã duyệt', data.summary.approvedExtensions],
      ['Công việc chờ phụ thuộc bên ngoài (WAITING)', data.summary.externalDependencyWaitingCount],
      ['Tổng số lượt từ chối nhận việc', data.summary.totalDeclines ?? 0],
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 44 }, { wch: 24 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Tong_Quan_KPI');

    // Sheet 2: Hiệu suất theo Phòng ban
    const deptRows = [
      ['Mã PB', 'Tên Phòng ban', 'Tổng việc', 'Hoàn thành', 'Đúng hạn', 'Tỷ lệ đúng hạn (%)', 'Đang quá hạn', 'Lượt gia hạn', 'Lượt từ chối'],
      ...data.byDepartment.map((d) => [
        d.code,
        d.name,
        d.total,
        d.completed,
        d.onTime,
        d.completed > 0 ? Math.round((d.onTime / d.completed) * 100) : 0,
        d.overdue,
        d.extensions,
        d.declines ?? 0,
      ]),
    ];
    const wsDept = XLSX.utils.aoa_to_sheet(deptRows);
    wsDept['!cols'] = [
      { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 13 }, { wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDept, 'Theo_Phong_Ban');

    // Sheet 3: Chi tiết KPI Nhân sự
    const empRows = [
      ['Mã NV', 'Họ và tên', 'Tổng việc', 'Hoàn thành', 'Đúng hạn', 'Tỷ lệ đúng hạn (%)', 'Đang quá hạn', 'Lượt gia hạn', 'Số lần từ chối', 'Xếp loại KPI'],
      ...data.byEmployee.map((e) => {
        const rate = e.completed > 0 ? Math.round((e.onTime / e.completed) * 100) : 0;
        const dec = e.declines ?? 0;
        return [
          e.employeeCode,
          e.fullName,
          e.total,
          e.completed,
          e.onTime,
          rate,
          e.overdue,
          e.extensions,
          dec,
          computeKpiRating(e.total, e.completed, e.onTime, e.overdue, dec),
        ];
      }),
    ];
    const wsEmp = XLSX.utils.aoa_to_sheet(empRows);
    wsEmp['!cols'] = [
      { wch: 12 }, { wch: 28 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 15 }, { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(wb, wsEmp, 'KPI_Nhan_Su');

    const safeTag = monthFilter ? monthFilter.replace('-', '_') : 'Toan_Ky';
    XLSX.writeFile(wb, `Bao_Cao_KPI_SAFCO_${safeTag}.xlsx`);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Print-only Executive Header */}
      <div className="hidden print:block border-b-2 border-navy-800 pb-4 mb-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/safco-logo.png" alt="SAFCO Fine Foods" className="h-10 w-auto" />
            <div>
              <div className="text-base font-bold text-navy-900">CÔNG TY CỔ PHẦN THỰC PHẨM SAFCO</div>
              <div className="text-xs text-slate-600">BÁO CÁO HIỆU SUẤT &amp; CHẤM ĐIỂM KPI GIAO VIỆC</div>
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div>Kỳ báo cáo: <strong>{periodLabel}</strong></div>
            <div>Phạm vi: <strong>{selectedDeptName}</strong></div>
            <div>Ngày in: {new Date().toLocaleDateString('vi-VN')}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <BarChart3 className="h-5 w-5 text-navy-800" />
            Báo cáo &amp; Phân tích Hiệu suất (KPI)
          </h1>
          <p className="text-sm text-slate-500">
            Tỷ lệ hoàn thành đúng hạn, quá hạn, số lần từ chối nhận việc và xuất nhanh Excel / PDF chấm KPI cuối tháng
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!data}
            className="btn-success px-3.5 py-2 text-xs"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Xuất Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={!data}
            className="btn-primary px-3.5 py-2 text-xs"
          >
            <Printer className="h-4 w-4" />
            Xuất PDF / In báo cáo
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">Kỳ báo cáo (Tháng)</label>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="input-field"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">Phòng ban</label>
          <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="input-field">
            <option value="">Tất cả phòng ban</option>
            {departments?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">Độ ưu tiên</label>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input-field">
            <option value="">Tất cả độ ưu tiên</option>
            {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">Trạng thái</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-field">
            <option value="">Tất cả trạng thái</option>
            {(Object.keys(STATUS_LABELS) as TaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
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
              <div className="text-xs text-slate-500">Gia hạn / Từ chối nhận việc</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {data.summary.totalExtensions}{' '}
                <span className="text-sm font-normal text-rose-600">/ {data.summary.totalDeclines ?? 0} từ chối</span>
              </div>
            </div>
          </div>

          <div className="card p-5 print:break-inside-avoid">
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
                    <Bar dataKey="total" name="Tổng việc" fill="#145B3A" />
                    <Bar dataKey="onTime" name="Đúng hạn" fill="#6FB33F" />
                    <Bar dataKey="overdue" name="Quá hạn" fill="#e11d48" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Bảng tổng hợp KPI theo Nhân viên</h2>
              <span className="text-xs text-slate-500">{periodLabel} • {selectedDeptName}</span>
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
                      <th className="px-4 py-3 text-right">Quá hạn</th>
                      <th className="px-4 py-3 text-right">Gia hạn</th>
                      <th className="px-4 py-3 text-right">Từ chối</th>
                      <th className="px-4 py-3 text-center">Xếp loại KPI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {data.byEmployee.map((e) => {
                      const dec = e.declines ?? 0;
                      const rating = computeKpiRating(e.total, e.completed, e.onTime, e.overdue, dec);
                      return (
                        <tr key={e.userId}>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {e.employeeCode} — {e.fullName}
                          </td>
                          <td className="px-4 py-3 text-right">{e.total}</td>
                          <td className="px-4 py-3 text-right font-medium text-emerald-700">{e.completed}</td>
                          <td className="px-4 py-3 text-right">{e.onTime}</td>
                          <td className="px-4 py-3 text-right font-medium text-rose-600">{e.overdue}</td>
                          <td className="px-4 py-3 text-right">{e.extensions}</td>
                          <td className={`px-4 py-3 text-right font-medium ${dec >= 3 ? 'text-rose-700 font-bold' : 'text-slate-700'}`}>
                            {dec}
                          </td>
                          <td className="px-4 py-3 text-center text-xs font-semibold text-navy-800">{rating}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Print-only signature block */}
          <div className="hidden print:grid grid-cols-3 gap-6 pt-8 text-center text-xs text-slate-700">
            <div>
              <div className="font-bold">Người lập biểu</div>
              <div className="mt-12 text-slate-400">(Ký, ghi rõ họ tên)</div>
            </div>
            <div>
              <div className="font-bold">Trưởng phòng / Quản lý</div>
              <div className="mt-12 text-slate-400">(Ký, ghi rõ họ tên)</div>
            </div>
            <div>
              <div className="font-bold">Ban Giám Đốc duyệt</div>
              <div className="mt-12 text-slate-400">(Ký, đóng dấu)</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
