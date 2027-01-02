import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CalendarDays, Clock, Paperclip, Repeat, UserCheck, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { departmentsApi, filesApi, handoversApi, tasksApi, usersApi } from '../api/endpoints';
import { EmployeePicker } from '../components/ui/EmployeePicker';
import { ErrorAlert, Modal } from '../components/ui/Feedback';
import { TeamMembersPicker } from '../components/ui/TeamMembersPicker';
import { useAuth } from '../context/AuthContext';
import { BorrowConfirmDetails } from '../types';
import {
  extractApiError,
  extractApiErrorInfo,
  formatWeekdaysSummary,
  fromVnDateTimeInputToIso,
  HIERARCHY_LABELS,
  HIERARCHY_RANK,
  toLocalDateTimeInputValue,
  WEEKDAY_OPTIONS,
} from '../utils/format';

const createTaskSchema = z
  .object({
    title: z.string().min(3, 'Tiêu đề tối thiểu 3 ký tự').max(255),
    description: z.string().optional(),
    assignmentType: z.enum(['DIRECT', 'GROUP', 'DEPARTMENT']),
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

function getVnPresetDate(daysOffset: number, hour = 17, minute = 0): string {
  const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
  const targetVn = new Date(
    Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate() + daysOffset, hour, minute, 0)
  );
  const targetUtc = new Date(targetVn.getTime() - 7 * 3600 * 1000);
  return toLocalDateTimeInputValue(targetUtc);
}

export function CreateTaskPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [initialFiles, setInitialFiles] = useState<File[]>([]);
  const [groupMemberIds, setGroupMemberIds] = useState<number[]>([]);
  const [groupLeadUserId, setGroupLeadUserId] = useState<number | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [recurrenceType, setRecurrenceType] = useState<'ONE_TIME' | 'WEEKLY'>('ONE_TIME');
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<number[]>(() => {
    const vnDow = new Date(Date.now() + 7 * 3600 * 1000).getUTCDay();
    return [vnDow];
  });
  const [recurrenceEndDate, setRecurrenceEndDate] = useState<string>('');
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

  const { data: workloadData } = useQuery({
    queryKey: ['workload', 'overview'],
    queryFn: () => handoversApi.workloadOverview(),
  });

  const defaultStart = toLocalDateTimeInputValue(new Date());
  const defaultDeadline = getVnPresetDate(3, 17, 0);

  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateTaskForm>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      assignmentType: 'DIRECT',
      priority: 'MEDIUM',
      mainAssigneeId: '',
      assignedDepartmentId: '',
      startDate: defaultStart,
      deadline: defaultDeadline,
    },
  });

  const assignmentType = watch('assignmentType');
  const mainAssigneeId = watch('mainAssigneeId') || '';

  const myRank = user ? HIERARCHY_RANK[user.hierarchyLevel] : 1;
  const myDeptIds = useMemo(() => new Set(user?.departments.map((d) => d.id) ?? []), [user]);
  const isCompanyWide =
    user?.hierarchyLevel === 'SSS' ||
    user?.hierarchyLevel === 'SS' ||
    user?.roles.includes('SUPER_ADMIN');

  const assignableEmployees = useMemo(() => {
    const all = usersData?.items ?? [];
    return all.filter((emp) => {
      if (emp.hierarchyLevel === 'SSS') return false;
      if (user?.roles.includes('SUPER_ADMIN') || user?.hierarchyLevel === 'SSS') return emp.id !== user?.id;
      return HIERARCHY_RANK[emp.hierarchyLevel] < myRank;
    });
  }, [usersData, user, myRank]);

  const assignableDepartments = useMemo(
    () => (departments ?? []).filter((d) => d.code !== 'BGD'),
    [departments]
  );

  const mutation = useMutation({
    mutationFn: async (args: { values: CreateTaskForm; confirmBorrow: boolean }) => {
      const { values, confirmBorrow } = args;
      const isGroup = values.assignmentType === 'GROUP';
      const backendAssignmentType = values.assignmentType === 'DEPARTMENT' ? 'DEPARTMENT' : 'DIRECT';
      const resolvedMainId = isGroup
        ? groupLeadUserId
        : values.assignmentType === 'DIRECT'
        ? Number(values.mainAssigneeId)
        : null;
      const resolvedCollaborators = isGroup
        ? groupMemberIds.filter((id) => id !== groupLeadUserId)
        : [];

      const created = await tasksApi.create({
        title: values.title,
        description: values.description || null,
        assignmentType: backendAssignmentType,
        assignedDepartmentId: values.assignmentType === 'DEPARTMENT' ? Number(values.assignedDepartmentId) : null,
        mainAssigneeId: resolvedMainId,
        collaboratorIds: resolvedCollaborators,
        priority: values.priority,
        startDate: fromVnDateTimeInputToIso(values.startDate),
        deadline: fromVnDateTimeInputToIso(values.deadline),
        confirmBorrow,
        recurrence:
          recurrenceType === 'WEEKLY'
            ? {
                type: 'WEEKLY',
                weekdays: recurrenceWeekdays.length > 0 ? recurrenceWeekdays : [1],
                endDate: recurrenceEndDate || null,
              }
            : { type: 'ONE_TIME', weekdays: [], endDate: null },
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
    setGroupError(null);
    if (values.assignmentType === 'GROUP') {
      if (groupMemberIds.length < 2) {
        setGroupError('Vui lòng chọn ít nhất 2 nhân sự để giao việc theo nhóm.');
        return;
      }
      if (!groupLeadUserId || !groupMemberIds.includes(groupLeadUserId)) {
        setGroupError('Vui lòng chỉ định 1 Trưởng nhóm công việc trong danh sách nhóm đã chọn.');
        return;
      }
    }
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
          <h1 className="text-xl font-bold text-navy-900">Giao việc mới</h1>
          <p className="text-sm text-slate-500">
            Cấp bậc: <span className="font-semibold text-navy-800">{user ? HIERARCHY_LABELS[user.hierarchyLevel] : ''}</span> — có thể giao trực tiếp cho cá nhân hoặc giao về phòng ban
          </p>
        </div>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}

      <form onSubmit={handleSubmit(onSubmit)} className="card space-y-5 p-6">
        <div>
          <label className="label-field">Hình thức giao việc</label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition ${
                assignmentType === 'DIRECT'
                  ? 'border-navy-600 bg-navy-50/70 ring-1 ring-navy-600/20'
                  : 'border-slate-200 hover:border-navy-300'
              }`}
            >
              <input type="radio" value="DIRECT" {...register('assignmentType')} className="mt-1 accent-navy-700" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Giao cá nhân</div>
                <div className="text-xs text-slate-500">Chọn 1 nhân sự thực hiện và nộp trực tiếp</div>
              </div>
            </label>
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition ${
                assignmentType === 'GROUP'
                  ? 'border-leaf-600 bg-leaf-50/70 ring-1 ring-leaf-500/30'
                  : 'border-slate-200 hover:border-navy-300'
              }`}
            >
              <input type="radio" value="GROUP" {...register('assignmentType')} className="mt-1 accent-navy-700" />
              <div>
                <div className="flex items-center gap-1 text-sm font-semibold text-slate-900">
                  <Users className="h-3.5 w-3.5 text-leaf-700" />
                  Giao theo Nhóm
                </div>
                <div className="text-xs text-slate-500">
                  Chọn nhiều người &amp; chỉ định 1 Trưởng nhóm duyệt kết quả trước khi nộp
                </div>
              </div>
            </label>
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition ${
                assignmentType === 'DEPARTMENT'
                  ? 'border-navy-600 bg-navy-50/70 ring-1 ring-navy-600/20'
                  : 'border-slate-200 hover:border-navy-300'
              }`}
            >
              <input type="radio" value="DEPARTMENT" {...register('assignmentType')} className="mt-1 accent-navy-700" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Giao cho Phòng ban</div>
                <div className="text-xs text-slate-500">Trưởng nhóm của phòng ban sẽ phân công lại cho nhân viên</div>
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
          <label className="label-field">Mô tả chi tiết &amp; yêu cầu đầu ra</label>
          <textarea
            rows={4}
            {...register('description')}
            placeholder="Nêu rõ mục tiêu, phạm vi công việc và tiêu chí nghiệm thu..."
            className="input-field"
          />
        </div>

        {/* Assignment Target: Direct Employee Picker, Group Team Picker, OR Department Select */}
        {assignmentType === 'DIRECT' ? (
          <div className="space-y-3 rounded-xl border border-navy-100 bg-navy-50/30 p-4">
            <EmployeePicker
              employees={assignableEmployees}
              departments={departments ?? []}
              value={mainAssigneeId}
              onChange={(empId) => setValue('mainAssigneeId', empId, { shouldValidate: true })}
              ownDepartmentIds={isCompanyWide ? null : myDeptIds}
              error={errors.mainAssigneeId?.message}
            />
            {(() => {
              const selectedEmpId = Number(mainAssigneeId);
              const empLoad = workloadData?.employees.find((e) => e.userId === selectedEmpId);
              if (!empLoad || empLoad.totalIncomplete < (workloadData?.threshold ?? 10)) return null;
              const lighterPeers = (workloadData?.employees ?? [])
                .filter((e) => e.userId !== empLoad.userId && e.totalIncomplete <= 3)
                .slice(0, 3);
              return (
                <div className="flex items-start gap-2.5 rounded-xl border-2 border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div className="space-y-1.5">
                    <div className="font-bold text-rose-800">
                      Cảnh báo quá tải nhân sự: {empLoad.fullName} đang có {empLoad.totalIncomplete} công việc chưa hoàn thành!
                    </div>
                    <p>
                      Nếu giao thêm công việc này, nhân sự sẽ vượt ngưỡng {workloadData?.threshold ?? 10} việc. Quản lý
                      nên cân nhắc điều phối sang nhân sự đang ít việc hơn:
                    </p>
                    {lighterPeers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {lighterPeers.map((peer) => (
                          <button
                            key={peer.userId}
                            type="button"
                            onClick={() => setValue('mainAssigneeId', String(peer.userId), { shouldValidate: true })}
                            className="rounded-full border border-sky-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
                          >
                            Chuyển sang {peer.fullName} ({peer.totalIncomplete} việc)
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : assignmentType === 'GROUP' ? (
          <div className="rounded-xl border border-leaf-200 bg-leaf-50/30 p-4">
            <TeamMembersPicker
              employees={assignableEmployees}
              departments={departments ?? []}
              memberIds={groupMemberIds}
              leadUserId={groupLeadUserId}
              onChange={({ memberIds, leadUserId }) => {
                setGroupMemberIds(memberIds);
                setGroupLeadUserId(leadUserId);
                setGroupError(null);
              }}
              error={groupError ?? undefined}
            />
          </div>
        ) : (
          <div>
            <label className="label-field">Phòng ban phụ trách *</label>
            <select {...register('assignedDepartmentId')} className="input-field">
              <option value="">-- Chọn phòng ban --</option>
              {assignableDepartments.map((d) => (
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="label-field">Độ ưu tiên *</label>
            <select {...register('priority')} className="input-field">
              <option value="LOW">Thấp</option>
              <option value="MEDIUM">Trung bình</option>
              <option value="HIGH">Cao</option>
              <option value="URGENT">Khẩn cấp</option>
            </select>
          </div>
          <div>
            <label className="label-field">Thời điểm bắt đầu (Giờ VN) *</label>
            <input type="datetime-local" {...register('startDate')} className="input-field" />
          </div>
          <div>
            <label className="label-field">Hạn hoàn thành — Deadline *</label>
            <input type="datetime-local" {...register('deadline')} className="input-field" />
            {errors.deadline && <p className="mt-1 text-xs text-rose-600">{errors.deadline.message}</p>}
          </div>
        </div>

        {/* Quick Deadline Presets UX */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
            <Clock className="h-3.5 w-3.5 text-navy-600" />
            Chọn nhanh hạn:
          </span>
          {[
            { label: 'Hôm nay 17:00', value: getVnPresetDate(0, 17, 0) },
            { label: 'Ngày mai 17:00', value: getVnPresetDate(1, 17, 0) },
            { label: '+3 ngày (17:00)', value: getVnPresetDate(3, 17, 0) },
            { label: '+1 tuần (17:00)', value: getVnPresetDate(7, 17, 0) },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setValue('deadline', preset.value, { shouldValidate: true })}
              className="rounded-full border border-navy-200 bg-white px-3 py-1 font-medium text-navy-800 transition hover:border-leaf-500 hover:bg-leaf-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Tần suất thực hiện (Phát sinh theo đợt vs Định kỳ hằng tuần) */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <label className="label-field mb-0 flex items-center gap-1.5">
            <Repeat className="h-4 w-4 text-navy-700" />
            Tần suất thực hiện
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setRecurrenceType('ONE_TIME')}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                recurrenceType === 'ONE_TIME'
                  ? 'border-navy-600 bg-white ring-1 ring-navy-600/20'
                  : 'border-slate-200 bg-white/60 hover:border-navy-300'
              }`}
            >
              <CalendarDays className={`mt-0.5 h-4 w-4 shrink-0 ${recurrenceType === 'ONE_TIME' ? 'text-navy-700' : 'text-slate-400'}`} />
              <div>
                <div className="text-sm font-semibold text-slate-900">Thực hiện theo đợt (Không lặp lại)</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  Công việc phát sinh cụ thể, thực hiện trọn gói theo đúng thời hạn đã thiết lập
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRecurrenceType('WEEKLY')}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                recurrenceType === 'WEEKLY'
                  ? 'border-leaf-600 bg-leaf-50/50 ring-1 ring-leaf-500/30'
                  : 'border-slate-200 bg-white/60 hover:border-navy-300'
              }`}
            >
              <Repeat className={`mt-0.5 h-4 w-4 shrink-0 ${recurrenceType === 'WEEKLY' ? 'text-leaf-700' : 'text-slate-400'}`} />
              <div>
                <div className="text-sm font-semibold text-slate-900">Định kỳ hằng tuần</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  Tự động tạo và giao lại công việc theo các ngày cố định mỗi tuần kèm thông báo Zalo
                </div>
              </div>
            </button>
          </div>

          {recurrenceType === 'WEEKLY' && (
            <div className="mt-3 space-y-3 rounded-xl border border-leaf-200 bg-white p-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Chọn các ngày lặp lại trong tuần *
                </label>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAY_OPTIONS.map((d) => {
                    const active = recurrenceWeekdays.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() => {
                          setRecurrenceWeekdays((prev) => {
                            if (prev.includes(d.value)) {
                              return prev.length > 1 ? prev.filter((x) => x !== d.value) : prev;
                            }
                            return [...prev, d.value];
                          });
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'border-navy-700 bg-navy-700 text-white shadow-xs'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-navy-300'
                        }`}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Ngày kết thúc chu kỳ (tùy chọn)
                  </label>
                  <input
                    type="date"
                    value={recurrenceEndDate}
                    onChange={(e) => setRecurrenceEndDate(e.target.value)}
                    className="input-field text-xs"
                  />
                </div>
                <div className="rounded-lg bg-navy-50/70 px-3 py-2 text-xs text-navy-900">
                  <span className="font-semibold">Chu kỳ áp dụng:</span> Hằng tuần vào{' '}
                  <strong>{formatWeekdaysSummary(recurrenceWeekdays)}</strong>
                  {recurrenceEndDate ? ` (đến hết ${recurrenceEndDate})` : ' (duy trì đến khi tạm dừng)'}.
                </div>
              </div>
            </div>
          )}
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
            className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-navy-700 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-navy-800"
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
                  Khi xác nhận mượn người, hệ thống sẽ tự động gửi thông báo (In-app &amp; Zalo) tới Trưởng nhóm của
                  phòng ban đó:
                </p>
                <ul className="mt-1 list-disc pl-4 text-xs font-medium text-amber-900">
                  {borrowPrompt.details.targetManagers.map((m) => (
                    <li key={m.id}>
                      {m.fullName} ({m.jobTitle ?? 'Trưởng nhóm'} — {m.departmentName})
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
