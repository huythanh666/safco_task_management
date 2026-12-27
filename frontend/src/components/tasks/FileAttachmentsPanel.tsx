import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Cloud, Download, ExternalLink, FileText, Paperclip, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { filesApi } from '../../api/endpoints';
import { SubtaskItem, TaskFileItem } from '../../types';
import { extractApiError, formatVnDateTime } from '../../utils/format';
import { ConfirmDialog, ErrorAlert } from '../ui/Feedback';

const FILE_CATEGORY_LABELS: Record<string, string> = {
  ASSIGNMENT: 'Tài liệu giao việc',
  INSTRUCTION: 'Hướng dẫn thực hiện',
  PROGRESS: 'Báo cáo tiến độ',
  RESULT: 'Kết quả hoàn thành',
  REVIEW: 'Nhận xét / Phản hồi duyệt',
};

function formatFileSize(bytesStr: string): string {
  const bytes = Number(bytesStr) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileAttachmentsPanel({
  taskId,
  files,
  subtasks = [],
  canUpload = true,
  currentUserId,
  isManager = false,
}: {
  taskId: number;
  files: TaskFileItem[];
  subtasks?: SubtaskItem[];
  canUpload?: boolean;
  currentUserId?: number;
  isManager?: boolean;
}) {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [category, setCategory] = useState('PROGRESS');
  const [subtaskId, setSubtaskId] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskFileItem | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const uploadMut = useMutation({
    mutationFn: () =>
      filesApi.upload(taskId, selectedFiles, {
        fileCategory: category,
        subtaskId: subtaskId ? Number(subtaskId) : null,
      }),
    onSuccess: () => {
      setSelectedFiles([]);
      setErrMsg(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      qc.invalidateQueries({ queryKey: ['tasks', taskId] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => filesApi.remove(id),
    onSuccess: () => {
      setDeleteTarget(null);
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['tasks', taskId] });
    },
    onError: (e) => setErrMsg(extractApiError(e)),
  });

  const handleDownload = async (file: TaskFileItem) => {
    setErrMsg(null);
    setDownloadingId(file.id);
    try {
      await filesApi.download(file.id, file.fileName);
    } catch (e) {
      setErrMsg(extractApiError(e, 'Không thể tải tệp xuống.'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-navy-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Tệp đính kèm ({files.length})
          </h2>
          <a
            href="https://drive.google.com/drive/folders/1Wssv0WSDXEk248GtEKazug_kDPQkuXdI"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-leaf-300 bg-leaf-50 px-2.5 py-0.5 text-[11px] font-semibold text-leaf-700 transition hover:bg-leaf-100"
            title="Mở thư mục lưu trữ Google Drive SAFCO"
          >
            <Cloud className="h-3 w-3" />
            Google Drive SAFCO
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
        <span className="text-xs text-slate-500">
          PDF, Office, Ảnh, Video, Nén (tối đa 25MB / 100MB)
        </span>
      </div>

      {errMsg && <ErrorAlert message={errMsg} />}

      {canUpload && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field text-xs">Phân loại tài liệu</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="input-field text-xs"
              >
                {Object.entries(FILE_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label} ({k})
                  </option>
                ))}
              </select>
            </div>
            {subtasks.length > 0 && (
              <div>
                <label className="label-field text-xs">Gắn vào công việc con (tùy chọn)</label>
                <select
                  value={subtaskId}
                  onChange={(e) => setSubtaskId(e.target.value)}
                  className="input-field text-xs"
                >
                  <option value="">-- Chung cho công việc cha --</option>
                  {subtasks.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.subtaskCode} — {s.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={(e) => {
                setErrMsg(null);
                setSelectedFiles(e.target.files ? Array.from(e.target.files) : []);
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-navy-800"
            />
            <button
              type="button"
              onClick={() => uploadMut.mutate()}
              disabled={uploadMut.isPending || selectedFiles.length === 0}
              className="btn-primary shrink-0 px-3.5 py-1.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploadMut.isPending ? 'Đang tải lên...' : `Tải lên (${selectedFiles.length})`}
            </button>
          </div>
        </div>
      )}

      {files.length === 0 ? (
        <p className="text-sm text-slate-500">Chưa có tệp đính kèm nào.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {files.map((f) => {
            const canDelete = isManager || f.uploader.id === currentUserId;
            return (
              <li key={f.id} className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5 min-w-0">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900">{f.fileName}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="rounded bg-navy-50 px-1.5 py-0.5 font-medium text-navy-800">
                        {FILE_CATEGORY_LABELS[f.fileCategory] ?? f.fileCategory}
                      </span>
                      <span>{formatFileSize(f.fileSize)}</span>
                      <span>• {f.uploader.fullName}</span>
                      <span>• {formatVnDateTime(f.createdAt)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDownload(f)}
                    disabled={downloadingId === f.id}
                    className="btn-secondary px-2.5 py-1 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {downloadingId === f.id ? 'Đang tải...' : 'Tải xuống'}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(f)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Xóa tệp"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="Xác nhận xóa tệp đính kèm"
        message={`Bạn chắc chắn muốn xóa tệp "${deleteTarget?.fileName}"? Thao tác sẽ được lưu vào lịch sử hoạt động.`}
        confirmLabel="Xóa tệp"
        isPending={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
