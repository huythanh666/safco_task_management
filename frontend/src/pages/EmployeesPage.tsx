import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, CheckCircle2, KeyRound, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { departmentsApi, usersApi } from '../api/endpoints';
import { HierarchyBadge, RoleBadge } from '../components/ui/Badges';
import { ConfirmDialog, EmptyState, ErrorAlert, LoadingState, Modal } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { EmployeeItem, HierarchyLevel, RoleCode } from '../types';
import { extractApiError, formatVnDateTime } from '../utils/format';

export function EmployeesPage() {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['SUPER_ADMIN']);
  const canResetPwd = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR']);
  const canHandover = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']);
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [hierarchyFilter, setHierarchyFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeItem | null>(null);
  const [resetTarget, setResetTarget] = useState<EmployeeItem | null>(null);
  const [resetCustomPwd, setResetCustomPwd] = useState('Safco@2027');
  const [resetNotifyZalo, setResetNotifyZalo] = useState(true);
  const [resetResultMsg, setResetResultMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [employeeCode, setEmployeeCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [hierarchyLevel, setHierarchyLevel] = useState<HierarchyLevel>('STAFF');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('Safco@2027');
  const [role, setRole] = useState<RoleCode>('EMPLOYEE');
  const [departmentId, setDepartmentId] = useState('');

  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });
  const { data, isLoading, error } = useQuery({
    queryKey: ['users', { search, hierarchyFilter, departmentFilter }],
    queryFn: () =>
      usersApi.list({
        page: 1,
        limit: 100,
        search: search || undefined,
        hierarchyLevel: hierarchyFilter || undefined,
        departmentId: departmentFilter ? Number(departmentFilter) : undefined,
      }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      usersApi.create({
        employeeCode,
        fullName,
        jobTitle: jobTitle || null,
        hierarchyLevel,
        email,
        phone: phone || null,
        password,
        roles: [role],
        departmentIds: departmentId ? [Number(departmentId)] : [],
        primaryDepartmentId: departmentId ? Number(departmentId) : null,
      }),
    onSuccess: () => {
      setShowCreate(false);
      setEmployeeCode('');
      setFullName('');
      setJobTitle('');
      setHierarchyLevel('STAFF');
      setEmail('');
      setPhone('');
      setFormErr(null);
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => setFormErr(extractApiError(e)),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => usersApi.remove(id),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const resetPwdMut = useMutation({
    mutationFn: () =>
      usersApi.resetPassword(resetTarget!.id, {
        newPassword: resetCustomPwd.trim() || 'Safco@2027',
        notifyZalo: resetNotifyZalo,
      }),
    onSuccess: (res) => {
      setResetTarget(null);
      setFormErr(null);
      setResetResultMsg(
        `Đã đặt lại mật khẩu cho ${res.fullName} (${res.email}) thành "${res.tempPassword}". Tài khoản sẽ được nhắc đổi mật khẩu ở lần đăng nhập kế tiếp.${
          res.zaloNotified ? ' Đã gửi thông báo qua Zalo Bot.' : ''
        }`
      );
    },
    onError: (e) => setFormErr(extractApiError(e)),
  });

  const handleHierarchySelect = (lvl: HierarchyLevel) => {
    setHierarchyLevel(lvl);
    if (lvl === 'SSS' || lvl === 'SS') setRole('DIRECTOR');
    else if (lvl === 'S') setRole('DEPARTMENT_LEAD');
    else setRole('EMPLOYEE');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Quản lý Nhân sự SAFCO</h1>
          <p className="text-sm text-slate-500">
            Cấp bậc quản trị từ cao xuống thấp (Ban điều hành → Quản lý → Trưởng nhóm → Nhân viên), chức vụ và phòng ban
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => {
              setFormErr(null);
              setShowCreate(true);
            }}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Thêm nhân viên
          </button>
        )}
      </div>

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã NV, họ tên, chức vụ..."
            className="input-field pl-9"
          />
        </div>
        <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="input-field">
          <option value="">Tất cả phòng ban</option>
          {departments?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select value={hierarchyFilter} onChange={(e) => setHierarchyFilter(e.target.value)} className="input-field">
          <option value="">Tất cả cấp bậc</option>
          <option value="SSS">1. Ban điều hành (Cao nhất)</option>
          <option value="SS">2. Quản lý</option>
          <option value="S">3. Trưởng nhóm</option>
          <option value="STAFF">4. Nhân viên</option>
        </select>
      </div>

      {resetResultMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div className="flex-1 text-xs">{resetResultMsg}</div>
          <button
            type="button"
            onClick={() => setResetResultMsg(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Đóng
          </button>
        </div>
      )}

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorAlert message={extractApiError(error)} />
      ) : !data?.items.length ? (
        <EmptyState title="Không tìm thấy nhân viên nào" />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Mã NV / Họ tên</th>
                  <th className="px-4 py-3">Chức vụ</th>
                  <th className="px-4 py-3">Phòng ban</th>
                  <th className="px-4 py-3">Cấp bậc</th>
                  <th className="px-4 py-3">Quyền hệ thống</th>
                  <th className="px-4 py-3">Đăng nhập gần nhất</th>
                  {(isAdmin || canHandover) && <th className="px-4 py-3 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {data.items.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{emp.fullName}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {emp.employeeCode} • {emp.email}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {emp.jobTitle ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {emp.departments.map((d) => d.name).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <HierarchyBadge level={emp.hierarchyLevel} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {emp.roles.map((r) => (
                          <RoleBadge key={r} role={r} />
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                      {formatVnDateTime(emp.lastLoginAt)}
                    </td>
                    {(isAdmin || canHandover) && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canHandover && emp.hierarchyLevel !== 'SSS' && (
                            <Link
                              to={`/workload?tab=handover&from=${emp.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50/60 px-2.5 py-1 text-xs font-medium text-navy-800 transition hover:bg-navy-100"
                              title="Chuyển giao các công việc chưa hoàn thành của nhân sự này"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              Chuyển giao
                            </Link>
                          )}
                          {canResetPwd && (
                            <button
                              type="button"
                              onClick={() => {
                                setFormErr(null);
                                setResetCustomPwd('Safco@2027');
                                setResetNotifyZalo(true);
                                setResetTarget(emp);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
                              title="Đặt lại mật khẩu tài khoản này"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Reset MK
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              onClick={() => setDeleteTarget(emp)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Vô hiệu hóa tài khoản"
                            >
                              <Trash2 className="h-4 w-4" />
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

      <Modal open={showCreate} title="Thêm tài khoản nhân viên mới" onClose={() => setShowCreate(false)}>
        <div className="space-y-4">
          {formErr && <ErrorAlert message={formErr} />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Mã nhân viên *</label>
              <input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} placeholder="SAF-0029" className="input-field" />
            </div>
            <div>
              <label className="label-field">Chức vụ</label>
              <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="VD: Kế toán, Cung ứng..." className="input-field" />
            </div>
          </div>
          <div>
            <label className="label-field">Họ và tên *</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-field" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Tên đăng nhập *</label>
              <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="VD: nguyenvana" className="input-field" />
            </div>
            <div>
              <label className="label-field">Mật khẩu khởi tạo *</label>
              <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="label-field">Cấp bậc *</label>
              <select
                value={hierarchyLevel}
                onChange={(e) => handleHierarchySelect(e.target.value as HierarchyLevel)}
                className="input-field"
              >
                <option value="STAFF">4. Nhân viên</option>
                <option value="S">3. Trưởng nhóm</option>
                <option value="SS">2. Quản lý</option>
                <option value="SSS">1. Ban điều hành (Cao nhất)</option>
              </select>
            </div>
            <div>
              <label className="label-field">Vai trò hệ thống *</label>
              <select value={role} onChange={(e) => setRole(e.target.value as RoleCode)} className="input-field">
                <option value="EMPLOYEE">Nhân viên</option>
                <option value="DEPARTMENT_LEAD">Trưởng nhóm</option>
                <option value="DIRECTOR">Ban điều hành / Quản lý</option>
                <option value="SUPER_ADMIN">Quản trị hệ thống</option>
              </select>
            </div>
            <div>
              <label className="label-field">Phòng ban</label>
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="input-field">
                <option value="">-- Chọn --</option>
                {departments?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowCreate(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => createMut.mutate()}
              disabled={createMut.isPending || !employeeCode || !fullName || !email}
              className="btn-primary"
            >
              Tạo tài khoản
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!resetTarget}
        title={`Đặt lại mật khẩu — ${resetTarget?.fullName ?? ''}`}
        onClose={() => setResetTarget(null)}
      >
        <div className="space-y-4">
          {formErr && <ErrorAlert message={formErr} />}
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Tài khoản <strong>{resetTarget?.email}</strong> ({resetTarget?.employeeCode}) sẽ bị đăng xuất khỏi các thiết
            bị cũ và được nhắc đổi mật khẩu cá nhân ở lần đăng nhập kế tiếp.
          </div>
          <div>
            <label className="label-field">Mật khẩu tạm thời mới (tối thiểu 8 ký tự) *</label>
            <input
              type="text"
              value={resetCustomPwd}
              onChange={(e) => setResetCustomPwd(e.target.value)}
              className="input-field font-mono"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={resetNotifyZalo}
              onChange={(e) => setResetNotifyZalo(e.target.checked)}
              className="accent-navy-700"
            />
            Gửi mật khẩu tạm thời về Zalo nhân sự (nếu đã liên kết Bot Safco Agent)
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetTarget(null)} className="btn-secondary">
              Hủy
            </button>
            <button
              type="button"
              onClick={() => resetPwdMut.mutate()}
              disabled={resetPwdMut.isPending || resetCustomPwd.trim().length < 8}
              className="btn-primary"
            >
              <KeyRound className="h-4 w-4" />
              {resetPwdMut.isPending ? 'Đang đặt lại...' : 'Xác nhận đặt lại mật khẩu'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Xác nhận vô hiệu hóa tài khoản"
        message={`Bạn chắc chắn muốn khóa và vô hiệu hóa tài khoản ${deleteTarget?.fullName} (${deleteTarget?.employeeCode})?`}
        confirmLabel="Vô hiệu hóa"
        isPending={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
