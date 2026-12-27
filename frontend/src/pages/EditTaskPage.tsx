import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { tasksApi } from '../api/endpoints';
import { ErrorAlert, LoadingState } from '../components/ui/Feedback';
import { TaskPriority } from '../types';
import { extractApiError, fromVnDateTimeInputToIso, toLocalDateTimeInputValue } from '../utils/format';

export function EditTaskPage() {
  const { id } = useParams();
  const taskId = Number(id);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: task, isLoading, error } = useQuery({
    queryKey: ['tasks', taskId],
    queryFn: () => tasksApi.getById(taskId),
    enabled: !!taskId,
  });

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [startDate, setStartDate] = useState('');

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setDescription(task.description ?? '');
      setPriority(task.priority);
      setStartDate(toLocalDateTimeInputValue(new Date(task.startDate)));
    }
  }, [task]);

  const mutation = useMutation({
    mutationFn: () =>
      tasksApi.update(taskId, {
        title,
        description,
        priority,
        startDate: startDate ? fromVnDateTimeInputToIso(startDate) : undefined,
        version: task?.version,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks', taskId] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      navigate(`/tasks/${taskId}`);
    },
  });

  if (isLoading) return <LoadingState />;
  if (error || !task) return <ErrorAlert message={extractApiError(error)} />;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center gap-3">
        <Link to={`/tasks/${taskId}`} className="btn-secondary px-3 py-1.5">
          <ArrowLeft className="h-4 w-4" />
          Quay lại
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Chỉnh sửa {task.taskCode}</h1>
          <p className="text-xs text-slate-500">Lưu ý: Thay đổi Deadline phải thực hiện qua quy trình Yêu cầu gia hạn</p>
        </div>
      </div>

      {mutation.error && <ErrorAlert message={extractApiError(mutation.error)} />}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="card space-y-4 p-6"
      >
        <div>
          <label className="label-field">Tiêu đề công việc *</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required className="input-field" />
        </div>
        <div>
          <label className="label-field">Mô tả chi tiết</label>
          <textarea
            rows={5}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label-field">Độ ưu tiên</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className="input-field">
              <option value="LOW">Thấp</option>
              <option value="MEDIUM">Trung bình</option>
              <option value="HIGH">Cao</option>
              <option value="URGENT">Khẩn cấp</option>
            </select>
          </div>
          <div>
            <label className="label-field">Ngày bắt đầu (Giờ VN)</label>
            <input
              type="datetime-local"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-field"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Link to={`/tasks/${taskId}`} className="btn-secondary">
            Hủy
          </Link>
          <button type="submit" disabled={mutation.isPending} className="btn-primary">
            {mutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
        </div>
      </form>
    </div>
  );
}
