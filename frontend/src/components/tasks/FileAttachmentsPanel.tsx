import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Info,
  Paperclip,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { filesApi } from '../../api/endpoints';
import { SubtaskItem, TaskFileItem } from '../../types';
import { extractApiError, formatVnDateTime } from '../../utils/format';
import { ConfirmDialog, ErrorAlert, Modal } from '../ui/Feedback';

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
  taskLeadName,
  isTaskLead = false,
  isCollaborator = false,
  isBossOnly = false,
  hasGroupMembers = false,
}: {
  taskId: number;
  files: TaskFileItem[];
  subtasks?: SubtaskItem[];
  canUpload?: boolean;
  currentUserId?: number;
  isManager?: boolean;
  taskLeadName?: string;
  isTaskLead?: boolean;
  isCollaborator?: boolean;
  isBossOnly?: boolean;
  hasGroupMembers?: boolean;
}) {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [category, setCategory] = useState(isCollaborator ? 'RESULT' : 'PROGRESS');
  const [subtaskId, setSubtaskId] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskFileItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<TaskFileItem | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    file: TaskFileItem;
    blobUrl: string;
    kind: 'image' | 'pdf' | 'text';
    textContent?: string;
  } | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<number | null>(null);

  const getPreviewKind = (f: TaskFileItem): 'image' | 'pdf' | 'text' | null => {
    const mime = (f.mimeType || '').toLowerCase();
    const name = f.fileName.toLowerCase();
    if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/.test(name)) return 'image';
    if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
    if (mime.startsWith('text/') || /\.(txt|csv|log|md|json)$/.test(name)) return 'text';
    return null;
  };

  const closePreview = () => {
    if (previewTarget?.blobUrl) {
      window.URL.revokeObjectURL(previewTarget.blobUrl);
    }
    setPreviewTarget(null);
  };

  const handlePreview = async (file: TaskFileItem) => {
    const kind = getPreviewKind(file);
    if (!kind) return;
    setErrMsg(null);
    setPreviewLoadingId(file.id);
    try {
      const blob = await filesApi.fetchBlob(file.id, file.mimeType);
      const blobUrl = window.URL.createObjectURL(blob);
      const textContent = kind === 'text' ? await blob.text() : undefined;
      setPreviewTarget({ file, blobUrl, kind, textContent });
    } catch (e) {
      setErrMsg(extractApiError(e, 'Không thể mở xem trước tệp này.'));
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const visibleFiles = isBossOnly
    ? files.filter(
        (f) => f.review?.status !== 'PENDING_LEAD_APPROVAL' && f.review?.status !== 'REJECTED'
      )
    : files;

  const hiddenPendingCount = isBossOnly
    ? files.filter((f) => f.review?.status === 'PENDING_LEAD_APPROVAL').length
    : 0;

  const pendingLeadReviewCount = files.filter(
    (f) => f.review?.status === 'PENDING_LEAD_APPROVAL'
  ).length;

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

  const reviewMut = useMutation({
    mutationFn: (args: { fileId: number; decision: 'APPROVE' | 'REJECT'; note?: string }) => {
      setReviewingId(args.fileId);
      return filesApi.review(args.fileId, { decision: args.decision, note: args.note });
    },
    onSuccess: () => {
      setReviewingId(null);
      setRejectTarget(null);
      setRejectNote('');
      setErrMsg(null);
      qc.invalidateQueries({ queryKey: ['tasks', taskId] });
    },
    onError: (e) => {
      setReviewingId(null);
      setErrMsg(extractApiError(e));
    },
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
        <div className="flex flex-wrap items-center gap-2">
          <Paperclip className="h-4 w-4 text-navy-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Tệp đính kèm ({visibleFiles.length})
          </h2>
          {isTaskLead && pendingLeadReviewCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
              <Clock className="h-3 w-3" />
              {pendingLeadReviewCount} tệp chờ bạn duyệt
            </span>
          )}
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

      {isBossOnly && hiddenPendingCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Hiện có <strong>{hiddenPendingCount} tệp kết quả</strong> do thành viên nhóm gửi lên đang chờ Trưởng nhóm{' '}
            <strong>{taskLeadName || 'phụ trách'}</strong> kiểm tra và phê duyệt nội bộ trước khi gửi lên cấp trên.
          </span>
        </div>
      )}

      {canUpload && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-3">
          {isCollaborator && hasGroupMembers && (
            <div className="flex items-start gap-2 rounded-lg border border-navy-200 bg-navy-50/60 px-3 py-2 text-xs text-navy-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
              <span>
                Khi bạn chọn phân loại <strong>Kết quả hoàn thành (RESULT)</strong>, tệp sẽ được gửi đến Trưởng nhóm{' '}
                <strong>{taskLeadName || 'phụ trách'}</strong> kiểm tra &amp; phê duyệt trước khi tổng hợp nộp lên cấp trên.
              </span>
            </div>
          )}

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

      {visibleFiles.length === 0 ? (
        <p className="text-sm text-slate-500">Chưa có tệp đính kèm nào.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {visibleFiles.map((f) => {
            const canDelete = isManager || f.uploader.id === currentUserId;
            const review = f.review;
            const isPendingLead = review?.status === 'PENDING_LEAD_APPROVAL';
            const isApprovedLead = review?.status === 'APPROVED';
            const isRejectedLead = review?.status === 'REJECTED';

            return (
              <li
                key={f.id}
                className={`flex flex-col justify-between gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center ${
                  isPendingLead
                    ? 'bg-amber-50/40'
                    : isRejectedLead
                    ? 'bg-rose-50/40'
                    : ''
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">{f.fileName}</span>
                      {isPendingLead && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          <Clock className="h-3 w-3" />
                          Chờ Trưởng nhóm duyệt
                        </span>
                      )}
                      {isApprovedLead && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                          title={
                            review?.reviewerName
                              ? `Đã duyệt bởi Trưởng nhóm ${review.reviewerName}`
                              : 'Trưởng nhóm đã phê duyệt'
                          }
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Trưởng nhóm đã duyệt
                        </span>
                      )}
                      {isRejectedLead && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                          <XCircle className="h-3 w-3" />
                          Yêu cầu gửi lại
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="rounded bg-navy-50 px-1.5 py-0.5 font-medium text-navy-800">
                        {FILE_CATEGORY_LABELS[f.fileCategory] ?? f.fileCategory}
                      </span>
                      <span>{formatFileSize(f.fileSize)}</span>
                      <span>• {f.uploader.fullName}</span>
                      <span>• {formatVnDateTime(f.createdAt)}</span>
                    </div>
                    {isRejectedLead && review?.reviewNote && (
                      <div className="mt-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
                        <strong>Phản hồi Trưởng nhóm ({review.reviewerName ?? taskLeadName}):</strong>{' '}
                        {review.reviewNote}
                      </div>
                    )}
                    {isApprovedLead && review?.reviewNote && (
                      <div className="mt-1 text-xs text-emerald-700">
                        Ghi chú duyệt ({review.reviewerName ?? taskLeadName}): {review.reviewNote}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                  {isTaskLead && isPendingLead && (
                    <>
                      <button
                        type="button"
                        onClick={() => reviewMut.mutate({ fileId: f.id, decision: 'APPROVE' })}
                        disabled={reviewMut.isPending && reviewingId === f.id}
                        className="btn-success px-2.5 py-1 text-xs"
                        title="Phê duyệt tệp kết quả này để tổng hợp gửi lên cấp trên"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Duyệt tệp
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTarget(f);
                          setRejectNote('');
                        }}
                        disabled={reviewMut.isPending && reviewingId === f.id}
                        className="btn-secondary border-rose-300 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50"
                        title="Từ chối và yêu cầu thành viên chỉnh sửa gửi lại"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Yêu cầu sửa
                      </button>
                    </>
                  )}
                  {getPreviewKind(f) && (
                    <button
                      type="button"
                      onClick={() => handlePreview(f)}
                      disabled={previewLoadingId === f.id}
                      className="btn-secondary border-navy-200 px-2.5 py-1 text-xs text-navy-800 hover:bg-navy-50"
                      title="Xem trước trực tiếp trên trình duyệt"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {previewLoadingId === f.id ? 'Đang mở...' : 'Xem trước'}
                    </button>
                  )}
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

      <Modal
        open={!!rejectTarget}
        title="Yêu cầu thành viên chỉnh sửa tệp kết quả"
        onClose={() => setRejectTarget(null)}
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            Bạn đang từ chối tệp <strong>{rejectTarget?.fileName}</strong> của{' '}
            <strong>{rejectTarget?.uploader.fullName}</strong>. Thành viên sẽ nhận được thông báo ngay trên hệ thống và
            Zalo để chỉnh sửa và gửi lại.
          </div>
          <div>
            <label className="label-field">Lý do yêu cầu chỉnh sửa *</label>
            <textarea
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Ví dụ: Số liệu mục 2 chưa khớp với hóa đơn, vui lòng kiểm tra và gửi lại bản cập nhật..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="btn-secondary">
              Hủy
            </button>
            <button
              type="button"
              onClick={() =>
                rejectTarget &&
                reviewMut.mutate({
                  fileId: rejectTarget.id,
                  decision: 'REJECT',
                  note: rejectNote.trim(),
                })
              }
              disabled={reviewMut.isPending || rejectNote.trim().length < 3}
              className="btn-danger"
            >
              {reviewMut.isPending ? 'Đang gửi...' : 'Gửi yêu cầu sửa'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Xem trước Ảnh / PDF / Văn bản trực tiếp */}
      <Modal
        open={!!previewTarget}
        title={previewTarget ? `Xem trước: ${previewTarget.file.fileName}` : 'Xem trước tệp'}
        onClose={closePreview}
        maxWidth="max-w-4xl"
      >
        {previewTarget && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Người tải: <strong className="text-slate-800">{previewTarget.file.uploader.fullName}</strong> •{' '}
                {formatFileSize(previewTarget.file.fileSize)} • {formatVnDateTime(previewTarget.file.createdAt)}
              </span>
              <div className="flex gap-2">
                <a
                  href={previewTarget.blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary px-2.5 py-1 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở tab mới
                </a>
                <button
                  type="button"
                  onClick={() => handleDownload(previewTarget.file)}
                  className="btn-primary px-2.5 py-1 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải xuống
                </button>
              </div>
            </div>

            {previewTarget.kind === 'image' && (
              <div className="flex max-h-[72vh] items-center justify-center overflow-auto rounded-xl border border-slate-200 bg-slate-900/5 p-3">
                <img
                  src={previewTarget.blobUrl}
                  alt={previewTarget.file.fileName}
                  className="max-h-[68vh] w-auto rounded-lg object-contain shadow-sm"
                />
              </div>
            )}

            {previewTarget.kind === 'pdf' && (
              <iframe
                src={previewTarget.blobUrl}
                title={previewTarget.file.fileName}
                className="h-[72vh] w-full rounded-xl border border-slate-200 bg-white"
              />
            )}

            {previewTarget.kind === 'text' && (
              <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800">
                {previewTarget.textContent}
              </pre>
            )}
          </div>
        )}
      </Modal>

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
