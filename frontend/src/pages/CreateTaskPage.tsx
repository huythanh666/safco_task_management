import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Paperclip, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { departmentsApi, filesApi, tasksApi, usersApi } from '../api/endpoints';
import { ErrorAlert, Modal } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { BorrowConfirmDetails } from '../types';
import {
  extractApiError,
  extractApiErrorInfo,
  fromVnDateTimeInputToIso,
  HIERARCHY_RANK,
  toLocalDateTimeInputValue,
} from '../utils/format';

const createTaskSchema = z
  .object({
    title: z.string().min(3, 'Tiêu đề tối thiểu 3 ký tự').max(255),
    description: z.string().optional(),
    assignmentType: z.enum(['DIRECT', 'DEPARTMENT']),
    assignedDepartmentId: z.string().optional(),
    mainAssigneeId: z.string().optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
    startDate: z.string().min(1, 'Chọn ngày bắt đầu'),
    deadline: z.string().min(1, 'Chọn hạn hoàn thành'),
  })
  .superRefine((v, ctx) => {
    if (v.assignmentType === 'DIRECT' && !v.mainAssigneeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mainAssigneeId'],
        message: 'Vui lòng chọn nhân viên thực hiện',
      });
    }
    if (v.assignmentType === 'DEPARTMENT' && !v.assignedDepartmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['assignedDepartmentId'],
        message: 'Vui lòng chọn phòng ban phụ trách',
      });
    }
  });

type CreateTaskForm = z.infer<typeof createTaskSchema>;

export function CreateTaskPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [initialFiles, setInitialFiles] = useState<File[]>([]);
  const [borrowPrompt, setBorrowPrompt] = useState<{
    values: CreateTaskForm;
    details: BorrowConfirmDetails;
  } | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });
  const { data: usersData } = useQuery({
    queryKey: ['users', 'all-select'],
    queryFn: () => usersApi.list({ page: 1, limit: 100 }),
  });

  const defaultStart = toLocalDateTimeInputValue(new Date());
  const defaultDeadline = toLocalDateTimeInputValue(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000));

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateTaskForm>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      assignmentType: 'DIRECT',
      priority: 'MEDIUM',
      startDate: defaultStart,
      deadline: defaultDeadline,
    },
  });

  const assignmentType = watch('assignmentType');

  // Filter employees strictly lower in hierarchy than current user (unless SSS / SUPER_ADMIN)
  const myRank = user ? HIERARCHY_RANK[user.hierarchyLevel] : 1;
  const myDeptIds = useMemo(() => new Set(user?.departments.map((d) => d.id) ?? []), [user]);
  const isCompanyWide =
    user?.hierarchyLevel === 'SSS' ||
    user?.hierarchyLevel === 'SS' ||
    user?.roles.includes('SUPER_ADMIN');

  const assignableEmployees = useMemo(() => {
    const all = usersData?.items ?? [];
    return all.filter((emp) => {
      if (user?.roles.includes('SUPER_ADMIN') || user?.hierarchyLevel === 'SSS') return emp.id !== user?.id;
      return HIERARCHY_RANK[emp.hierarchyLevel] < myRank;
    });
  }, [usersData, user, myRank]);

  const mutation = useMutation({
    mutationFn: async (args: { values: CreateTaskForm; confirmBorrow: boolean }) => {
      const { values, confirmBorrow } = args;
      const created = await tasksApi.create({
        title: values.title,
        description: values.description || null,
        assignmentType: values.assignmentType,
        assignedDepartmentId: values.assignmentType === 'DEPARTMENT' ? Number(values.assignedDepartmentId) : null,
        mainAssigneeId: values.assignmentType === 'DIRECT' ? Number(values.mainAssigneeId) : null,
        priority: values.priority,
        startDate: fromVnDateTimeInputToIso(values.startDate),
        deadline: fromVnDateTimeInputToIso(values.deadline),
        confirmBorrow,
      });
      if (initialFiles.length > 0) {
        await filesApi.upload(created.id, initialFiles, { fileCategory: 'ASSIGNMENT' });
      }
      return created;
    },
    onSuccess: (created) => {
      setBorrowPrompt(null);
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['reports'] });
      navigate(`/tasks/${created.id}`);
    },
    onError: (err, vars) => {
      const info = extractApiErrorInfo<BorrowConfirmDetails>(err);
      if (info.code === 'BORROW_CONFIRMATION_REQUIRED' && info.details) {
        setErrMsg(null);
        setBorrowPrompt({ values: vars.values, details: info.details });
        return;
      }
      setErrMsg(extractApiError(err));
    },
  });

  const onSubmit = (values: CreateTaskForm) => {
    setErrMsg(null);
    mutation.mutate({ values, confirmBorrow: false });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <Link to="/tasks" className="btn-secondary px-3 py-1.5">
          <ArrowLeft className="h-4 w-4" />
          Quay lại
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Giao việc mới</h1>
          <p className="text-sm text-slate-500">
            Cấp trên ({user?.hierarchyLevel}) có thể giao trực tiếp cho cá nhân hoặc giao về phòng ban
          </p>
        </div>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}

      <form onSubmit={handleSubmit(onSubmit)} className="card space-y-5 p-6">
        <div>
          <label className="label-field">Hình thức giao việc</label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                assignmentType === 'DIRECT' ? 'border-navy-700 bg-navy-50/60' : 'border-slate-200'
              }`}
            >
              <input type="radio" value="DIRECT" {...register('assignmentType')} className="mt-1" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Giao trực tiếp cá nhân</div>
                <div className="text-xs text-slate-500">Nhân sự nhận thông báo, thực hiện và nộp trực tiếp</div>
              </div>
            </label>
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                assignmentType === 'DEPARTMENT' ? 'border-navy-700 bg-navy-50/60' : 'border-slate-200'
              }`}
            >
              <input type="radio" value="DEPARTMENT" {...register('assignmentType')} className="mt-1" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Giao cho Phòng ban</div>
                <div className="text-xs text-slate-500">Quản lý (cấp S) của phòng ban sẽ phân công lại cho cấp dưới</div>
              </div>
            </label>
          </div>
        </div>

        <div>
          <label className="label-field">Tiêu đề công việc *</label>
          <input
            type="text"
            {...register('title')}
            placeholder="Ví dụ: Đối soát bảng giá thu mua tuần 52 toàn hệ thống"
            className="input-field"
          />
          {errors.title && <p className="mt-1 text-xs text-rose-600">{errors.title.message}</p>}
        </div>

        <div>
          <label className="label-field">Mô tả chi tiết & yêu cầu đầu ra</label>
          <textarea
            rows={4}
            {...register('description')}
            placeholder="Nêu rõ mục tiêu, phạm vi công việc và tiêu chí nghiệm thu..."
            className="input-field"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {assignmentType === 'DIRECT' ? (
            <div>
              <label className="label-field">Nhân sự thực hiện *</label>
              <select {...register('mainAssigneeId')} className="input-field">
                <option value="">-- Chọn nhân sự --</option>
                {assignableEmployees.map((u) => {
                  const deptName = u.departments[0]?.name ?? 'Chưa phân phòng';
                  const isOtherDept =
                    !isCompanyWide && !u.departments.some((d) => myDeptIds.has(d.id));
                  return (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.jobTitle ?? u.hierarchyLevel}) — {deptName}
                      {isOtherDept ? ' [Mượn người]' : ''}
                    </option>
                  );
                })}
              </select>
              {errors.mainAssigneeId && (
                <p className="mt-1 text-xs text-rose-600">{errors.mainAssigneeId.message}</p>
              )}
            </div>
          ) : (
            <div>
              <label className="label-field">Phòng ban phụ trách *</label>
              <select {...register('assignedDepartmentId')} className="input-field">
                <option value="">-- Chọn phòng ban --</option>
                {departments?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.memberCount} nhân sự)
                  </option>
                ))}
              </select>
              {errors.assignedDepartmentId && (
                <p className="mt-1 text-xs text-rose-600">{errors.assignedDepartmentId.message}</p>
              )}
            </div>
          )}

          <div>
            <label className="label-field">Độ ưu tiên *</label>
            <select {...register('priority')} className="input-field">
              <option value="LOW">Thấp</option>
              <option value="MEDIUM">Trung bình</option>
              <option value="HIGH">Cao</option>
              <option value="URGENT">Khẩn cấp</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label-field">Thời điểm bắt đầu (Giờ VN) *</label>
            <input type="datetime-local" {...register('startDate')} className="input-field" />
          </div>
          <div>
            <label className="label-field">Hạn hoàn thành — Deadline (Giờ VN) *</label>
            <input type="datetime-local" {...register('deadline')} className="input-field" />
            {errors.deadline && <p className="mt-1 text-xs text-rose-600">{errors.deadline.message}</p>}
          </div>
        </div>

        <div>
          <label className="label-field flex items-center gap-1.5">
            <Paperclip className="h-4 w-4 text-slate-500" />
            Tệp đính kèm giao việc (tùy chọn)
          </label>
          <input
            type="file"
            multiple
            onChange={(e) => setInitialFiles(e.target.files ? Array.from(e.target.files) : [])}
            className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
          />
          {initialFiles.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Đã chọn {initialFiles.length} tệp: {initialFiles.map((f) => f.name).join(', ')}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <Link to="/tasks" className="btn-secondary">
            Hủy bỏ
          </Link>
          <button type="submit" disabled={mutation.isPending} className="btn-primary">
            {mutation.isPending ? 'Đang tạo công việc...' : 'Xác nhận giao việc'}
          </button>
        </div>
      </form>

      {/* Modal xác nhận Mượn người */}
      <Modal
        open={!!borrowPrompt}
        title="Xác nhận mượn nhân sự khác phòng ban"
        onClose={() => setBorrowPrompt(null)}
      >
        {borrowPrompt && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-1">
                <p>
                  Nhân viên <strong>{borrowPrompt.details.employee.fullName}</strong> (
                  {borrowPrompt.details.employee.jobTitle ?? borrowPrompt.details.employee.employeeCode}) thuộc{' '}
                  <strong>{borrowPrompt.details.targetDepartment?.name ?? 'phòng ban khác'}</strong>.
                </p>
                <p className="text-xs text-amber-800">
                  Khi xác nhận mượn người, hệ thống sẽ tự động gửi thông báo (In-app &amp; Zalo) tới Quản lý (S) của
                  phòng ban đó:
                </p>
                <ul className="mt-1 list-disc pl-4 text-xs font-medium text-amber-900">
                  {borrowPrompt.details.targetManagers.map((m) => (
                    <li key={m.id}>
                      {m.fullName} ({m.jobTitle ?? 'Quản lý S'} — {m.departmentName})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBorrowPrompt(null)} className="btn-secondary">
                Hủy
              </button>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate({ values: borrowPrompt.values, confirmBorrow: true })}
                className="btn-primary"
              >
                <UserCheck className="h-4 w-4" />
                Xác nhận mượn người &amp; Giao việc
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
