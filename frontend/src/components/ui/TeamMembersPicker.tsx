import { Building2, Check, Crown, Search, UserPlus, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DepartmentItem, EmployeeItem } from '../../types';
import { HierarchyBadge } from './Badges';

function normalizeVietnamese(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export interface TeamMembersPickerProps {
  employees: EmployeeItem[];
  departments: DepartmentItem[];
  memberIds: number[];
  leadUserId: number | null;
  onChange: (next: { memberIds: number[]; leadUserId: number | null }) => void;
  error?: string;
}

export function TeamMembersPicker({
  employees,
  departments,
  memberIds,
  leadUserId,
  onChange,
  error,
}: TeamMembersPickerProps) {
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [query, setQuery] = useState('');

  const selectedSet = useMemo(() => new Set(memberIds), [memberIds]);
  const selectedEmployees = useMemo(
    () =>
      memberIds
        .map((id) => employees.find((e) => e.id === id))
        .filter((e): e is EmployeeItem => !!e),
    [memberIds, employees]
  );

  const filteredCandidates = useMemo(() => {
    const deptNum = selectedDeptId ? Number(selectedDeptId) : null;
    const normQuery = normalizeVietnamese(query);
    return employees.filter((emp) => {
      if (deptNum && !emp.departments.some((d) => d.id === deptNum)) return false;
      if (!normQuery) return true;
      const haystack = normalizeVietnamese(
        `${emp.fullName} ${emp.employeeCode} ${emp.jobTitle ?? ''} ${emp.departments.map((d) => d.name).join(' ')}`
      );
      return haystack.includes(normQuery);
    });
  }, [employees, selectedDeptId, query]);

  const toggleMember = (empId: number) => {
    if (selectedSet.has(empId)) {
      const nextMembers = memberIds.filter((id) => id !== empId);
      const nextLead = leadUserId === empId ? (nextMembers[0] ?? null) : leadUserId;
      onChange({ memberIds: nextMembers, leadUserId: nextLead });
    } else {
      const nextMembers = [...memberIds, empId];
      const nextLead = leadUserId ?? empId;
      onChange({ memberIds: nextMembers, leadUserId: nextLead });
    }
  };

  const setLead = (empId: number) => {
    if (!selectedSet.has(empId)) return;
    onChange({ memberIds, leadUserId: empId });
  };

  return (
    <div className="space-y-4">
      {/* Selected Group Members & Lead Designation */}
      <div className="rounded-xl border border-navy-200 bg-white p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-navy-900">
            <Users className="h-4 w-4 text-navy-700" />
            Nhóm thực hiện đã chọn ({selectedEmployees.length} nhân sự)
          </div>
          <span className="text-[11px] text-slate-500">
            Bấm biểu tượng vương miện để chỉ định <strong>Trưởng nhóm công việc</strong>
          </span>
        </div>

        {selectedEmployees.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-4 text-center text-xs text-slate-500">
            Chưa chọn nhân sự nào. Hãy tìm và chọn ít nhất 2 nhân sự bên dưới để lập nhóm thực hiện.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {selectedEmployees.map((emp) => {
              const isLead = emp.id === leadUserId;
              return (
                <div
                  key={emp.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                    isLead
                      ? 'border-amber-400 bg-amber-50/70 ring-1 ring-amber-300/60'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-slate-900">{emp.fullName}</span>
                      {isLead ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                          <Crown className="h-2.5 w-2.5" />
                          Trưởng nhóm công việc
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          Thành viên phối hợp
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      {emp.jobTitle ?? emp.employeeCode} • {emp.departments[0]?.name ?? '—'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!isLead && (
                      <button
                        type="button"
                        onClick={() => setLead(emp.id)}
                        className="rounded-md border border-amber-300 bg-white px-2 py-1 text-[10px] font-semibold text-amber-800 transition hover:bg-amber-50"
                        title="Chỉ định làm Trưởng nhóm của công việc này"
                      >
                        <Crown className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleMember(emp.id)}
                      className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                      title="Gỡ khỏi nhóm"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="rounded-lg bg-leaf-50/70 px-3 py-2 text-[11px] text-navy-900">
          <strong>Quy trình duyệt kết quả nhóm:</strong> Các thành viên phối hợp khi tải lên tệp{' '}
          <em>Kết quả hoàn thành</em> sẽ chuyển tới <strong>Trưởng nhóm công việc</strong> kiểm tra &amp; phê duyệt
          trước khi Trưởng nhóm tổng hợp nộp lên cấp trên.
        </div>
      </div>

      {/* Search & Filter Candidates */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label-field flex items-center gap-1.5 text-xs">
            <Building2 className="h-3.5 w-3.5 text-navy-600" />
            Lọc theo phòng ban (tùy chọn)
          </label>
          <select
            value={selectedDeptId}
            onChange={(e) => setSelectedDeptId(e.target.value)}
            className="input-field text-xs"
          >
            <option value="">Tất cả phòng ban ({employees.length} nhân sự)</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-field flex items-center gap-1.5 text-xs">
            <UserPlus className="h-3.5 w-3.5 text-navy-600" />
            Tìm và thêm nhân sự vào nhóm
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Gõ tên không dấu, chức vụ hoặc mã NV..."
              className="input-field pl-8 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Candidate List */}
      <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 divide-y divide-slate-100">
        {filteredCandidates.length === 0 ? (
          <div className="py-5 text-center text-xs text-slate-500">Không tìm thấy nhân sự phù hợp.</div>
        ) : (
          filteredCandidates.map((emp) => {
            const checked = selectedSet.has(emp.id);
            const isLead = emp.id === leadUserId;
            return (
              <button
                key={emp.id}
                type="button"
                onClick={() => toggleMember(emp.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                  checked ? 'bg-navy-50/80 text-navy-900' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{emp.fullName}</span>
                    <HierarchyBadge level={emp.hierarchyLevel} />
                    {isLead && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        <Crown className="h-2.5 w-2.5" />
                        Trưởng nhóm
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-slate-500">
                    {emp.employeeCode} • {emp.jobTitle ?? 'Nhân viên'} — {emp.departments[0]?.name ?? '—'}
                  </div>
                </div>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                    checked
                      ? 'border-navy-700 bg-navy-700 text-white'
                      : 'border-slate-300 bg-white text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })
        )}
      </div>

      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}
