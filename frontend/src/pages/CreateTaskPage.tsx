import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Paperclip } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { departmentsApi, filesApi, tasksApi, usersApi } from '../api/endpoints';
import { ErrorAlert } from '../components/ui/Feedback';
import { extractApiError, fromVnDateTimeInputToIso, toLocalDateTimeInputValue } from '../utils/format';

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
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mainAssigneeId'], message: 'Vui lòng chọn nhân viên thực hiện' });
    }
    if (v.assignmentType === 'DEPARTMENT' && !v.assignedDepartmentId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assignedDepartmentId'], message: 'Vui lòng chọn phòng ban phụ trách' });
    }
  });

type CreateTaskForm = z.infer<typeof createTaskSchema>;

export function CreateTaskPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [initialFiles, setInitialFiles] = useState<File[]>([]);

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

  const mutation = useMutation({
    mutationFn: async (values: CreateTaskForm) => {
      const created = await tasksApi.create({
        title: values.title,
        description: values.description || null,
        assignmentType: values.assignmentType,
        assignedDepartmentId: values.assignmentType === 'DEPARTMENT' ? Number(values.assignedDepartmentId) : null,
        mainAssigneeId: values.assignmentType === 'DIRECT' ? Number(values.mainAssigneeId) : null,
        priority: values.priority,
        startDate: fromVnDateTimeInputToIso(values.startDate),
        deadline: fromVnDateTimeInputToIso(values.deadline),
      });
      if (initialFiles.length > 0) {
        await filesApi.upload(created.id, initialFiles, { fileCategory: 'ASSIGNMENT' });
      }
      return created;
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['reports'] });
      navigate(`/tasks/${created.id}`);
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <Link to="/tasks" className="btn-secondary px-3 py-1.5">
          <ArrowLeft className="h-4 w-4" />
          Quay lại
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Giao việc mới</h1>
          <p className="text-sm text-slate-500">Chọn giao trực tiếp cho cá nhân hoặc giao cấp phòng ban để Trưởng phòng điều phối</p>
        </div>
      </div>

      {mutation.error && <ErrorAlert message={extractApiError(mutation.error)} />}

      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="card space-y-5 p-6">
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
                <div className="text-sm font-semibold text-slate-900">Giao trực tiếp nhân viên</div>
                <div className="text-xs text-slate-500">Nhân viên nhận thông báo, thực hiện và nộp trực tiếp</div>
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
                <div className="text-xs text-slate-500">Trưởng phòng tiếp nhận, chia subtask cho nhân viên trong phòng</div>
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
              <label className="label-field">Nhân viên thực hiện *</label>
              <select {...register('mainAssigneeId')} className="input-field">
                <option value="">-- Chọn nhân viên --</option>
                {usersData?.items.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.employeeCode} — {u.fullName}
                  </option>
                ))}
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
                    {d.name} (TP: {d.leadUser?.fullName ?? 'Chưa gán'})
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
    </div>
  );
}
