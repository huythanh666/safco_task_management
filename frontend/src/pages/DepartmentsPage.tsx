import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { departmentsApi, usersApi } from '../api/endpoints';
import { HierarchyBadge } from '../components/ui/Badges';
import { EmptyState, ErrorAlert, LoadingState, Modal } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../utils/format';

export function DepartmentsPage() {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['SUPER_ADMIN']);
  const qc = useQueryClient();

  const [showCreate, setShowCreate] = useState(false);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [leadUserId, setLeadUserId] = useState('');
  const [newMemberId, setNewMemberId] = useState('');

  const { data: departments, isLoading, error } = useQuery({
    queryKey: ['departments'],
    queryFn: departmentsApi.list,
  });

  const { data: usersData } = useQuery({
    queryKey: ['users', 'all-dept'],
    queryFn: () => usersApi.list({ page: 1, limit: 100 }),
  });

  const { data: deptDetail } = useQuery({
    queryKey: ['departments', selectedDeptId],
    queryFn: () => departmentsApi.getById(selectedDeptId!),
    enabled: !!selectedDeptId,
  });

  const createMut = useMutation({
    mutationFn: () =>
      departmentsApi.create({
        code,
        name,
        description: description || null,
        leadUserId: Number(leadUserId),
      }),
    onSuccess: () => {
      setShowCreate(false);
      setCode('');
      setName('');
      setDescription('');
      setLeadUserId('');
      setFormErr(null);
      qc.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (e) => setFormErr(extractApiError(e)),
  });

  const addMemberMut = useMutation({
    mutationFn: () => departmentsApi.addMember(selectedDeptId!, Number(newMemberId), false),
    onSuccess: () => {
      setNewMemberId('');
      qc.invalidateQueries({ queryKey: ['departments'] });
      qc.invalidateQueries({ queryKey: ['departments', selectedDeptId] });
    },
    onError: (e) => setFormErr(extractApiError(e)),
  });

  const removeMemberMut = useMutation({
    mutationFn: (uid: number) => departmentsApi.removeMember(selectedDeptId!, uid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['departments'] });
      qc.invalidateQueries({ queryKey: ['departments', selectedDeptId] });
    },
    onError: (e) => setFormErr(extractApiError(e)),
  });

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorAlert message={extractApiError(error)} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Quản lý Phòng ban</h1>
          <p className="text-sm text-slate-500">Cơ cấu tổ chức, Trưởng phòng phụ trách và nhân sự từng phòng ban</p>
        </div>
        {isAdmin && (
          <button onClick={() => setShowCreate(true)} className="btn-primary">
            <Plus className="h-4 w-4" />
            Thêm phòng ban
          </button>
        )}
      </div>

      {!departments?.length ? (
        <EmptyState title="Chưa có phòng ban nào" />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {departments.map((d) => (
            <div key={d.id} className="card flex flex-col justify-between p-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="rounded-md bg-navy-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-navy-900">
                    {d.code}
                  </span>
                  <span className="text-xs text-slate-500">{d.taskCount} công việc</span>
                </div>
                <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Building2 className="h-4 w-4 text-navy-700" />
                  {d.name}
                </h3>
                <p className="text-xs text-slate-500">{d.description || 'Chưa có mô tả.'}</p>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3 text-xs">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Trưởng phòng:</span>
                  <span className="font-semibold text-slate-900">{d.leadUser?.fullName ?? 'Chưa gán'}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-slate-600">
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    Thành viên:
                  </span>
                  <span className="font-semibold text-slate-900">{d.memberCount} nhân sự</span>
                </div>
                <button
                  onClick={() => {
                    setFormErr(null);
                    setSelectedDeptId(d.id);
                  }}
                  className="btn-secondary mt-3 w-full py-1.5 text-xs"
                >
                  Xem & Quản lý thành viên
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Department Modal */}
      <Modal open={showCreate} title="Tạo phòng ban mới" onClose={() => setShowCreate(false)}>
        <div className="space-y-4">
          {formErr && <ErrorAlert message={formErr} />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Mã phòng ban *</label>
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: QA_QC" className="input-field" />
            </div>
            <div>
              <label className="label-field">Trưởng phòng phụ trách *</label>
              <select value={leadUserId} onChange={(e) => setLeadUserId(e.target.value)} className="input-field">
                <option value="">-- Chọn Trưởng phòng --</option>
                {usersData?.items.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.employeeCode} — {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label-field">Tên phòng ban *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Phòng Quản lý Chất lượng" className="input-field" />
          </div>
          <div>
            <label className="label-field">Mô tả</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowCreate(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => createMut.mutate()}
              disabled={createMut.isPending || !code || !name || !leadUserId}
              className="btn-primary"
            >
              Tạo phòng ban
            </button>
          </div>
        </div>
      </Modal>

      {/* Members Modal */}
      <Modal
        open={!!selectedDeptId}
        title={`Thành viên — ${deptDetail?.name ?? ''}`}
        onClose={() => setSelectedDeptId(null)}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          {formErr && <ErrorAlert message={formErr} />}
          {isAdmin && (
            <div className="flex gap-2">
              <select value={newMemberId} onChange={(e) => setNewMemberId(e.target.value)} className="input-field flex-1">
                <option value="">-- Chọn nhân viên để thêm vào phòng --</option>
                {usersData?.items.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.employeeCode} — {u.fullName}
                  </option>
                ))}
              </select>
              <button
                onClick={() => addMemberMut.mutate()}
                disabled={!newMemberId || addMemberMut.isPending}
                className="btn-primary shrink-0"
              >
                <UserPlus className="h-4 w-4" />
                Thêm
              </button>
            </div>
          )}

          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {deptDetail?.members?.map((m) => (
              <div key={m.id} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                    <span>{m.fullName}</span>
                    <HierarchyBadge level={m.hierarchyLevel} />
                    {deptDetail.leadUser?.id === m.id && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Phụ trách chính
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    {m.employeeCode} • {m.jobTitle ?? 'Nhân viên'} • {m.email}
                  </div>
                </div>
                {isAdmin && deptDetail.leadUser?.id !== m.id && (
                  <button
                    onClick={() => removeMemberMut.mutate(m.id)}
                    className="text-xs font-medium text-rose-600 hover:underline"
                  >
                    Gỡ
                  </button>
                )}
              </div>
            ))}
            {!deptDetail?.members?.length && (
              <div className="p-4 text-center text-xs text-slate-500">Chưa có thành viên nào.</div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
