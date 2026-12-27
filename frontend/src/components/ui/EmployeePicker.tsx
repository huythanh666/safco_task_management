import { Building2, Check, ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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

export interface EmployeePickerProps {
  employees: EmployeeItem[];
  departments: DepartmentItem[];
  value: string;
  onChange: (employeeId: string) => void;
  /** IDs of departments that do NOT trigger a borrow warning (e.g. actor's dept or parent task dept). Pass null if company-wide (SSS/SS). */
  ownDepartmentIds?: Set<number> | null;
  placeholder?: string;
  departmentLabel?: string;
  employeeLabel?: string;
  error?: string;
}

export function EmployeePicker({
  employees,
  departments,
  value,
  onChange,
  ownDepartmentIds = null,
  placeholder = 'Gõ tên, chức vụ hoặc mã nhân viên (VD: Thanh, Ke toan, SAF-0010)...',
  departmentLabel = 'Lọc theo phòng ban (tùy chọn)',
  employeeLabel = 'Chọn nhân sự thực hiện *',
  error,
}: EmployeePickerProps) {
  const [selectedDeptId, setSelectedDeptId] = useState<string>('');
  const [query, setQuery] = useState<string>('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedEmployee = useMemo(
    () => employees.find((e) => String(e.id) === value) ?? null,
    [employees, value]
  );

  // Close dropdown on click outside
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filteredEmployees = useMemo(() => {
    const deptNum = selectedDeptId ? Number(selectedDeptId) : null;
    const normQuery = normalizeVietnamese(query);

    return employees.filter((emp) => {
      if (deptNum && !emp.departments.some((d) => d.id === deptNum)) {
        return false;
      }
      if (!normQuery) return true;
      const haystack = normalizeVietnamese(
        `${emp.fullName} ${emp.employeeCode} ${emp.jobTitle ?? ''} ${emp.email} ${emp.departments.map((d) => d.name).join(' ')}`
      );
      return haystack.includes(normQuery);
    });
  }, [employees, selectedDeptId, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, selectedDeptId]);

  const isBorrowedEmployee = (emp: EmployeeItem): boolean => {
    if (!ownDepartmentIds) return false;
    return !emp.departments.some((d) => ownDepartmentIds.has(d.id));
  };

  const handleSelect = (emp: EmployeeItem) => {
    onChange(String(emp.id));
    setQuery('');
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, Math.max(0, filteredEmployees.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredEmployees[highlightIdx];
      if (target) handleSelect(target);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* Step 1 (Optional): Department Filter */}
      <div>
        <label className="label-field flex items-center gap-1.5">
          <Building2 className="h-3.5 w-3.5 text-navy-600" />
          {departmentLabel}
        </label>
        <select
          value={selectedDeptId}
          onChange={(e) => {
            setSelectedDeptId(e.target.value);
            // If current selected employee is not in the newly selected dept, keep selection or let user re-pick smoothly
            setIsOpen(true);
          }}
          className="input-field"
        >
          <option value="">Tất cả phòng ban ({employees.length} nhân sự)</option>
          {departments.map((d) => {
            const count = employees.filter((emp) => emp.departments.some((ed) => ed.id === d.id)).length;
            return (
              <option key={d.id} value={d.id}>
                {d.name} ({count} nhân sự)
              </option>
            );
          })}
        </select>
        <p className="mt-1 text-[11px] text-slate-500">
          Không bắt buộc — có thể bỏ qua để gõ tìm nhanh trên toàn công ty.
        </p>
      </div>

      {/* Step 2: Searchable Employee Autocomplete Combobox */}
      <div ref={containerRef} className="relative">
        <label className="label-field">{employeeLabel}</label>

        {selectedEmployee && !isOpen ? (
          <div
            onClick={() => {
              setIsOpen(true);
              setTimeout(() => inputRef.current?.focus(), 10);
            }}
            className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-navy-300 bg-navy-50/50 px-3 py-2 text-sm transition hover:border-navy-500"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-semibold text-navy-900">{selectedEmployee.fullName}</span>
                <HierarchyBadge level={selectedEmployee.hierarchyLevel} />
                {isBorrowedEmployee(selectedEmployee) && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    Mượn người
                  </span>
                )}
              </div>
              <div className="truncate text-xs text-slate-600">
                {selectedEmployee.jobTitle ?? selectedEmployee.employeeCode} •{' '}
                {selectedEmployee.departments[0]?.name ?? 'Chưa phân phòng'}
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setQuery('');
                setIsOpen(true);
                setTimeout(() => inputRef.current?.focus(), 10);
              }}
              className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-rose-600"
              title="Bỏ chọn"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onFocus={() => setIsOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsOpen(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder={selectedEmployee ? `${selectedEmployee.fullName} (gõ để đổi người)...` : placeholder}
              className="input-field pl-9 pr-8"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() => setIsOpen((o) => !o)}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              tabIndex={-1}
            >
              <ChevronDown className={`h-4 w-4 transition ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
        )}

        {isOpen && (
          <div className="absolute z-40 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
            {filteredEmployees.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-500">
                Không tìm thấy nhân sự phù hợp với &ldquo;{query}&rdquo;
                {selectedDeptId && (
                  <button
                    type="button"
                    onClick={() => setSelectedDeptId('')}
                    className="mt-1.5 block w-full font-semibold text-navy-700 hover:underline"
                  >
                    Tìm trên tất cả phòng ban →
                  </button>
                )}
              </div>
            ) : (
              filteredEmployees.map((emp, idx) => {
                const isSelected = String(emp.id) === value;
                const borrowed = isBorrowedEmployee(emp);
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => handleSelect(emp)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      idx === highlightIdx
                        ? 'bg-navy-50 text-navy-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{emp.fullName}</span>
                        <HierarchyBadge level={emp.hierarchyLevel} />
                        {borrowed && (
                          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Mượn người
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {emp.employeeCode} • {emp.jobTitle ?? 'Nhân viên'} —{' '}
                        <span className="font-medium text-slate-600">
                          {emp.departments[0]?.name ?? 'Chưa phân phòng'}
                        </span>
                      </div>
                    </div>
                    {isSelected && <Check className="h-4 w-4 shrink-0 text-navy-700" />}
                  </button>
                );
              })
            )}
          </div>
        )}

        {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
      </div>
    </div>
  );
}
