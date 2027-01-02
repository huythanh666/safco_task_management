import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle,
  Crown,
  Edit3,
  GitBranch,
  History,
  ListChecks,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Plus,
  Repeat,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { approvalsApi, commentsApi, deadlinesApi, departmentsApi, handoversApi, subtasksApi, tasksApi, usersApi } from '../api/endpoints';
import { FileAttachmentsPanel } from '../components/tasks/FileAttachmentsPanel';
import { OverdueBadge, PriorityBadge, ProgressBar, StatusBadge } from '../components/ui/Badges';
import { EmployeePicker } from '../components/ui/EmployeePicker';
import { ConfirmDialog, ErrorAlert, LoadingState, Modal } from '../components/ui/Feedback';
import { TeamMembersPicker } from '../components/ui/TeamMembersPicker';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { BorrowConfirmDetails, DeclineEscalationWarningDetails, HandoverReasonType, SubtaskItem, TaskPriority } from '../types';
import {
  APPROVAL_STATUS_LABELS,
  extractApiError,
  extractApiErrorInfo,
  extractDeclineReason,
  formatVnDateTime,
  formatWeekdaysSummary,
  fromVnDateTimeInputToIso,
  HIERARCHY_RANK,
  toLocalDateTimeInputValue,
} from '../utils/format';

export function TaskDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const taskId = Number(id);
  const { user, hasAnyRole } = useAuth();
  const { isConnected } = useRealtime();
  const qc = useQueryClient();

  const [actionError, setActionError] = useState<string | null>(null);
  const [progressVal, setProgressVal] = useState<number>(0);
  const [progressStatus, setProgressStatus] = useState<'IN_PROGRESS' | 'WAITING'>('IN_PROGRESS');
  const [progressNote, setProgressNote] = useState('');
  const [showProgressModal, setShowProgressModal] = useState(false);

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submissionNote, setSubmissionNote] = useState('');

  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionComment, setRevisionComment] = useState('');

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [showDeclineModal, setShowDeclineModal] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [declineEscalationPrompt, setDeclineEscalationPrompt] =
    useState<DeclineEscalationWarningDetails | null>(null);

  const [showExtModal, setShowExtModal] = useState(false);
  const [extDeadline, setExtDeadline] = useState('');
  const [extReason, setExtReason] = useState('');

  const [showSubtaskModal, setShowSubtaskModal] = useState(false);
  const [subTitle, setSubTitle] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [subAssigneeId, setSubAssigneeId] = useState('');
  const [subPriority, setSubPriority] = useState<TaskPriority>('MEDIUM');
  const [subDeadline, setSubDeadline] = useState('');
  const [borrowSubPrompt, setBorrowSubPrompt] = useState<BorrowConfirmDetails | null>(null);

  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editTeamMemberIds, setEditTeamMemberIds] = useState<number[]>([]);
  const [editTeamLeadId, setEditTeamLeadId] = useState<number | null>(null);

  const [showHandoverModal, setShowHandoverModal] = useState(false);
  const [handoverToUserId, setHandoverToUserId] = useState('');
  const [handoverReasonType, setHandoverReasonType] = useState<HandoverReasonType>('LEAVE');
  const [handoverReasonNote, setHandoverReasonNote] = useState('');

  const [commentText, setCommentText] = useState('');
  const [mentionedUserIds, setMentionedUserIds] = useState<number[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [newChecklistTitle, setNewChecklistTitle] = useState('');

  const { data: task, isLoading, error } = useQuery({
    queryKey: ['tasks', taskId],
    queryFn: () => tasksApi.getById(taskId),
    enabled: !!taskId,
    refetchInterval: 6000,
  });

  const { data: comments } = useQuery({
    queryKey: ['tasks', taskId, 'comments'],
    queryFn: () => commentsApi.listByTask(taskId),
    enabled: !!taskId,
    refetchInterval: 4000,
  });

  const { data: reminders } = useQuery({
    queryKey: ['tasks', taskId, 'reminders'],
    queryFn: () => deadlinesApi.listTaskReminders(taskId),
    enabled: !!taskId,
  });

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: departmentsApi.list,
    enabled: !!taskId,
  });

  const { data: usersData } = useQuery({
    queryKey: ['users', 'all-subtask-assign'],
    queryFn: () => usersApi.list({ page: 1, limit: 100 }),
    enabled: !!taskId,
  });

  const isCompanyWide =
    user?.hierarchyLevel === 'SSS' ||
    user?.hierarchyLevel === 'SS' ||
    user?.roles.includes('SUPER_ADMIN');

  const eligibleSubordinates = useMemo(() => {
    const all = usersData?.items ?? [];
    const myRank = user ? HIERARCHY_RANK[user.hierarchyLevel] : 1;
    return all.filter((emp) => {
      if (emp.hierarchyLevel === 'SSS') return false;
      if (user?.roles.includes('SUPER_ADMIN') || user?.hierarchyLevel === 'SSS') return emp.id !== user?.id;
      return HIERARCHY_RANK[emp.hierarchyLevel] < myRank;
    });
  }, [usersData, user]);

  const ownSubtaskDeptIds = useMemo(() => {
    if (isCompanyWide) return null;
    if (task?.assignedDepartmentId) return new Set([task.assignedDepartmentId]);
    return new Set(user?.departments.map((d) => d.id) ?? []);
  }, [isCompanyWide, task?.assignedDepartmentId, user]);

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['tasks', taskId] });
    qc.invalidateQueries({ queryKey: ['tasks', taskId, 'comments'] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['reports'] });
    qc.invalidateQueries({ queryKey: ['deadlines'] });
  };

  const acceptMut = useMutation({
    mutationFn: () => tasksApi.accept(taskId),
    onSuccess: refreshAll,
    onError: (e) => setActionError(extractApiError(e)),
  });

  const declineMut = useMutation({
    mutationFn: (confirmEscalation: boolean) => tasksApi.decline(taskId, declineReason, confirmEscalation),
    onSuccess: () => {
      setDeclineEscalationPrompt(null);
      setShowDeclineModal(false);
      setDeclineReason('');
      setActionError(null);
      refreshAll();
    },
    onError: (e) => {
      const info = extractApiErrorInfo<DeclineEscalationWarningDetails>(e);
      if (info.code === 'DECLINE_ESCALATION_WARNING' && info.details) {
        setActionError(null);
        setShowDeclineModal(false);
        setDeclineEscalationPrompt(info.details);
        return;
      }
      setActionError(extractApiError(e));
    },
  });

  const redispatchMut = useMutation({
    mutationFn: () => tasksApi.redispatch(taskId, 'Cấp trên yêu cầu tiếp nhận lại công việc'),
    onSuccess: () => {
      setActionError(null);
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const progressMut = useMutation({
    mutationFn: () =>
      tasksApi.updateProgress(taskId, {
        progressPercent: progressVal,
        status: progressStatus,
        note: progressNote || undefined,
        version: task?.version,
      }),
    onSuccess: () => {
      setShowProgressModal(false);
      setProgressNote('');
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const submitMut = useMutation({
    mutationFn: () => tasksApi.submit(taskId, { submissionNote, version: task?.version }),
    onSuccess: () => {
      setShowSubmitModal(false);
      setSubmissionNote('');
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const approveMut = useMutation({
    mutationFn: () => tasksApi.approve(taskId, 'Đã nghiệm thu hoàn thành'),
    onSuccess: refreshAll,
    onError: (e) => setActionError(extractApiError(e)),
  });

  const revisionMut = useMutation({
    mutationFn: () => tasksApi.requestRevision(taskId, revisionComment),
    onSuccess: () => {
      setShowRevisionModal(false);
      setRevisionComment('');
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const cancelMut = useMutation({
    mutationFn: () => tasksApi.cancel(taskId, cancelReason || 'Hủy theo yêu cầu quản lý'),
    onSuccess: () => {
      setShowCancelModal(false);
      setCancelReason('');
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const extMut = useMutation({
    mutationFn: () =>
      approvalsApi.requestTaskExtension(taskId, {
        requestedDeadline: fromVnDateTimeInputToIso(extDeadline),
        reason: extReason,
      }),
    onSuccess: () => {
      setShowExtModal(false);
      setExtReason('');
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const createSubMut = useMutation({
    mutationFn: (confirmBorrow: boolean) =>
      subtasksApi.create(taskId, {
        title: subTitle,
        description: subDesc || null,
        assignedTo: Number(subAssigneeId),
        priority: subPriority,
        deadline: fromVnDateTimeInputToIso(subDeadline),
        confirmBorrow,
      }),
    onSuccess: () => {
      setBorrowSubPrompt(null);
      setShowSubtaskModal(false);
      setSubTitle('');
      setSubDesc('');
      setSubAssigneeId('');
      setActionError(null);
      refreshAll();
    },
    onError: (e) => {
      const info = extractApiErrorInfo<BorrowConfirmDetails>(e);
      if (info.code === 'BORROW_CONFIRMATION_REQUIRED' && info.details) {
        setActionError(null);
        setBorrowSubPrompt(info.details);
        return;
      }
      setActionError(extractApiError(e));
    },
  });

  const commentMut = useMutation({
    mutationFn: () =>
      commentsApi.create(taskId, {
        content: commentText,
        mentionedUserIds: Array.from(new Set(mentionedUserIds)),
      }),
    onSuccess: () => {
      setCommentText('');
      setMentionedUserIds([]);
      setMentionQuery(null);
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const addChecklistMut = useMutation({
    mutationFn: () => tasksApi.addChecklistItem(taskId, newChecklistTitle.trim()),
    onSuccess: () => {
      setNewChecklistTitle('');
      qc.invalidateQueries({ queryKey: ['tasks', taskId] });
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const toggleChecklistMut = useMutation({
    mutationFn: (args: { itemId: string; isDone: boolean }) =>
      tasksApi.updateChecklistItem(taskId, args.itemId, { isDone: args.isDone }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', taskId] }),
    onError: (e) => setActionError(extractApiError(e)),
  });

  const deleteChecklistMut = useMutation({
    mutationFn: (itemId: string) => tasksApi.deleteChecklistItem(taskId, itemId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', taskId] }),
    onError: (e) => setActionError(extractApiError(e)),
  });

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase();
    const q = norm(mentionQuery);
    return (usersData?.items ?? [])
      .filter((emp) => emp.id !== user?.id)
      .filter((emp) => !q || norm(`${emp.fullName} ${emp.employeeCode}`).includes(q))
      .slice(0, 6);
  }, [mentionQuery, usersData, user]);

  const handleCommentChange = (val: string) => {
    setCommentText(val);
    const match = val.match(/(?:^|\s)@([^\s@]{0,24})$/);
    if (match) {
      setMentionQuery(match[1]);
    } else {
      setMentionQuery(null);
    }
  };

  const handlePickMention = (emp: { id: number; fullName: string }) => {
    const replaced = commentText.replace(/(^|\s)@[^\s@]{0,24}$/, `$1@${emp.fullName} `);
    setCommentText(replaced);
    setMentionedUserIds((prev) => (prev.includes(emp.id) ? prev : [...prev, emp.id]));
    setMentionQuery(null);
  };

  const toggleRecurrenceMut = useMutation({
    mutationFn: (nextActive: boolean) => tasksApi.updateRecurrence(taskId, { isActive: nextActive }),
    onSuccess: refreshAll,
    onError: (e) => setActionError(extractApiError(e)),
  });

  const triggerRecurrenceMut = useMutation({
    mutationFn: () => tasksApi.triggerRecurrence(taskId),
    onSuccess: (spawned) => {
      refreshAll();
      navigate(`/tasks/${spawned.id}`);
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const updateTeamMut = useMutation({
    mutationFn: () => {
      if (!editTeamLeadId) throw new Error('Vui lòng chỉ định Trưởng nhóm công việc');
      return tasksApi.updateTeam(taskId, {
        leadUserId: editTeamLeadId,
        collaboratorIds: editTeamMemberIds.filter((uid) => uid !== editTeamLeadId),
      });
    },
    onSuccess: () => {
      setShowTeamModal(false);
      setActionError(null);
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const singleHandoverMut = useMutation({
    mutationFn: () => {
      if (!task) throw new Error('Thiếu thông tin công việc');
      return handoversApi.create({
        fromUserId: task.mainAssigneeId,
        toUserId: Number(handoverToUserId),
        reasonType: handoverReasonType,
        reasonNote: handoverReasonNote.trim(),
        taskIds: [task.id],
        subtaskIds: [],
        transferAll: false,
      });
    },
    onSuccess: () => {
      setShowHandoverModal(false);
      setHandoverToUserId('');
      setHandoverReasonNote('');
      setActionError(null);
      qc.invalidateQueries({ queryKey: ['workload'] });
      qc.invalidateQueries({ queryKey: ['handovers'] });
      refreshAll();
    },
    onError: (e) => setActionError(extractApiError(e)),
  });

  const subtaskActionMut = useMutation({
    mutationFn: async (args: { type: 'accept' | 'submit' | 'approve' | 'revise'; subtask: SubtaskItem }) => {
      if (args.type === 'accept') return subtasksApi.accept(args.subtask.id);
      if (args.type === 'submit') return subtasksApi.submit(args.subtask.id, 'Đã hoàn thành công việc con');
      if (args.type === 'approve') return subtasksApi.approve(args.subtask.id, 'Đạt yêu cầu');
      return subtasksApi.requestRevision(args.subtask.id, 'Cần bổ sung chi tiết và nộp lại');
    },
    onSuccess: refreshAll,
    onError: (e) => setActionError(extractApiError(e)),
  });

  if (isLoading) return <LoadingState />;
  if (error || !task) return <ErrorAlert message={extractApiError(error)} />;

  const isExec = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR']);
  const isLedDept =
    !!task.assignedDepartmentId &&
    (user?.ledDepartments.some((d) => d.id === task.assignedDepartmentId) ?? false);
  const isTaskLead = task.mainAssigneeId === user?.id;
  const collaborators = task.assignees.filter((a) => a.userId !== task.mainAssigneeId);
  const hasGroupMembers = collaborators.length > 0;
  const isCollaborator = !isTaskLead && collaborators.some((a) => a.userId === user?.id);
  const isBossOnly = !isTaskLead && !isCollaborator && (isExec || task.createdBy === user?.id);
  const isAssignee = isTaskLead || isCollaborator;
  const isActive = task.status !== 'COMPLETED' && task.status !== 'CANCELLED';
  const canWork = isActive && (isAssignee || (task.assignmentType === 'DEPARTMENT' && isLedDept));
  const canSubmitTask = canWork && (!hasGroupMembers || isTaskLead || (task.assignmentType === 'DEPARTMENT' && isLedDept));
  const canCreateSubtask = isActive && (isLedDept || isExec || isTaskLead);
  const canApproveTask = task.status === 'SUBMITTED' && (isExec || task.createdBy === user?.id);
  const canManageTeam = isActive && (isExec || task.createdBy === user?.id);
  const pendingLeadFilesCount = (task.files ?? []).filter(
    (f) => f.review?.status === 'PENDING_LEAD_APPROVAL'
  ).length;
  const declinedReasonText = extractDeclineReason(task.submissionNote);

  const openEditTeamModal = () => {
    const memberIds = Array.from(new Set([task.mainAssigneeId, ...collaborators.map((c) => c.userId)]));
    setEditTeamMemberIds(memberIds);
    setEditTeamLeadId(task.mainAssigneeId);
    setShowTeamModal(true);
  };

  return (
    <div className="space-y-6">
      {/* Header & Action Bar */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/tasks" className="btn-secondary px-2.5 py-1 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" />
              Danh sách
            </Link>
            <span className="font-mono text-xs font-semibold text-slate-500">{task.taskCode}</span>
            <StatusBadge status={task.status} submissionNote={task.submissionNote} />
            <PriorityBadge priority={task.priority} />
            {hasGroupMembers && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                <Users className="h-3 w-3" />
                Nhóm ({1 + collaborators.length} người)
              </span>
            )}
            {task.recurrence?.type === 'WEEKLY' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-leaf-300 bg-leaf-50 px-2.5 py-0.5 text-xs font-semibold text-leaf-700">
                <Repeat className="h-3 w-3" />
                Định kỳ hằng tuần
              </span>
            )}
            <OverdueBadge isOverdue={task.isOverdue} isAtRisk={task.isAtRisk} />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{task.title}</h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {canSubmitTask && (task.status === 'PENDING_ACCEPTANCE' || task.status === 'NEW') && (
            <>
              <button onClick={() => acceptMut.mutate()} disabled={acceptMut.isPending} className="btn-primary">
                <CheckCircle className="h-4 w-4" />
                Tiếp nhận việc
              </button>
              <button
                onClick={() => setShowDeclineModal(true)}
                className="btn-secondary border-rose-300 text-rose-700 hover:bg-rose-50"
              >
                <XCircle className="h-4 w-4" />
                Từ chối nhận việc
              </button>
            </>
          )}
          {canWork && task.status !== 'SUBMITTED' && (
            <>
              <button
                onClick={() => {
                  setProgressVal(task.progressPercent);
                  setShowProgressModal(true);
                }}
                className="btn-secondary"
              >
                Cập nhật tiến độ
              </button>
              {canSubmitTask && (
                <>
                  <button onClick={() => setShowSubmitModal(true)} className="btn-success">
                    <Send className="h-4 w-4" />
                    Nộp kết quả
                  </button>
                  <button
                    onClick={() => {
                      setExtDeadline(
                        toLocalDateTimeInputValue(new Date(new Date(task.currentDeadline).getTime() + 48 * 3600 * 1000))
                      );
                      setShowExtModal(true);
                    }}
                    className="btn-secondary"
                  >
                    <CalendarClock className="h-4 w-4" />
                    Xin gia hạn
                  </button>
                </>
              )}
            </>
          )}
          {canApproveTask && (
            <>
              <button onClick={() => approveMut.mutate()} disabled={approveMut.isPending} className="btn-success">
                <CheckCircle className="h-4 w-4" />
                Phê duyệt hoàn thành
              </button>
              <button onClick={() => setShowRevisionModal(true)} className="btn-secondary border-orange-300 text-orange-700">
                <RotateCcw className="h-4 w-4" />
                Yêu cầu sửa
              </button>
            </>
          )}
          {(isExec || task.createdBy === user?.id || isLedDept) && isActive && (
            <button
              type="button"
              onClick={() => {
                setHandoverToUserId('');
                setHandoverReasonNote('');
                setShowHandoverModal(true);
              }}
              className="btn-secondary border-navy-200 text-navy-800 hover:bg-navy-50"
            >
              <ArrowLeftRight className="h-4 w-4" />
              Chuyển giao
            </button>
          )}
          {(isExec || task.createdBy === user?.id) && isActive && (
            <>
              <Link to={`/tasks/${task.id}/edit`} className="btn-secondary">
                <Edit3 className="h-4 w-4" />
                Sửa
              </Link>
              <button onClick={() => setShowCancelModal(true)} className="btn-danger">
                <XCircle className="h-4 w-4" />
                Hủy việc
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && <ErrorAlert message={actionError} />}

      {isTaskLead && pendingLeadFilesCount > 0 && isActive && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <div className="font-semibold">
              Có {pendingLeadFilesCount} tệp kết quả từ thành viên nhóm đang chờ bạn phê duyệt
            </div>
            <p className="mt-0.5 text-xs text-amber-800">
              Với vai trò <strong>Trưởng nhóm công việc</strong>, vui lòng kiểm tra và bấm{' '}
              <strong>Duyệt tệp</strong> (hoặc <strong>Yêu cầu sửa</strong>) ở mục <em>Tệp đính kèm</em> bên dưới trước
              khi nộp kết quả lên cấp trên ({task.creator.fullName}).
            </p>
          </div>
        </div>
      )}

      {isCollaborator && isActive && (
        <div className="flex items-start gap-3 rounded-xl border border-navy-200 bg-navy-50/70 px-4 py-3 text-sm text-navy-900">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-navy-700" />
          <div>
            <div className="font-semibold">Bạn đang tham gia với vai trò Thành viên phối hợp trong nhóm</div>
            <p className="mt-0.5 text-xs text-slate-700">
              Khi hoàn thành phần việc của mình, hãy tải tệp <strong>Kết quả hoàn thành (RESULT)</strong> tại mục{' '}
              <em>Tệp đính kèm</em> bên dưới. Tệp sẽ được chuyển tới Trưởng nhóm{' '}
              <strong>{task.mainAssignee.fullName}</strong> kiểm tra &amp; phê duyệt trước khi Trưởng nhóm nộp kết quả
              chính thức lên cấp trên.
            </p>
          </div>
        </div>
      )}

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Left 2 cols */}
        <div className="space-y-6 xl:col-span-2">
          {/* Description & Submission */}
          <div className="card p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Mô tả công việc</h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
              {task.description || 'Chưa có mô tả chi tiết.'}
            </p>
            {declinedReasonText ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-rose-800">
                    <XCircle className="h-4 w-4 shrink-0" />
                    <span>Nhân viên đã từ chối tiếp nhận công việc này</span>
                    {task.submissionNote?.includes('ĐÃ BÁO CÁO TỔNG GIÁM ĐỐC') && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-700 px-2.5 py-0.5 text-[11px] font-bold text-white">
                        <AlertTriangle className="h-3 w-3" />
                        ĐÃ BÁO CÁO TỔNG GIÁM ĐỐC
                      </span>
                    )}
                  </div>
                  {(isExec || task.createdBy === user?.id) && isActive && (
                    <button
                      type="button"
                      onClick={() => redispatchMut.mutate()}
                      disabled={redispatchMut.isPending}
                      className="btn-primary px-3 py-1 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {redispatchMut.isPending ? 'Đang gửi...' : 'Yêu cầu tiếp nhận lại'}
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-rose-900">
                  <span className="font-semibold">Lý do từ chối:</span> {declinedReasonText}
                </p>
              </div>
            ) : task.submissionNote ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3.5 text-sm">
                <div className="font-semibold text-indigo-900">Nội dung báo cáo nộp kết quả:</div>
                <p className="mt-1 whitespace-pre-wrap text-indigo-800">{task.submissionNote}</p>
              </div>
            ) : null}
          </div>

          {/* Quick Checklist */}
          <div className="card p-5 space-y-3.5">
            {(() => {
              const items = task.checklist ?? [];
              const doneCount = items.filter((i) => i.isDone).length;
              const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ListChecks className="h-4 w-4 text-navy-700" />
                      <h2 className="text-base font-semibold text-slate-900">
                        Checklist nhanh ({doneCount}/{items.length})
                      </h2>
                    </div>
                    {items.length > 0 && (
                      <span className="rounded-full bg-leaf-50 px-2.5 py-0.5 text-xs font-semibold text-leaf-700">
                        {pct}% hoàn thành
                      </span>
                    )}
                  </div>

                  {items.length > 0 && <ProgressBar value={pct} />}

                  {items.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Chưa có đầu mục kiểm tra nào. Thêm nhanh các bước cần làm mà không cần tách công việc con.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={item.isDone}
                              disabled={!isActive || toggleChecklistMut.isPending}
                              onChange={(e) =>
                                toggleChecklistMut.mutate({ itemId: item.id, isDone: e.target.checked })
                              }
                              className="mt-1 h-4 w-4 shrink-0 accent-navy-700"
                            />
                            <div className="min-w-0">
                              <span className={item.isDone ? 'text-slate-400 line-through' : 'text-slate-800'}>
                                {item.title}
                              </span>
                              {item.isDone && item.completedByName && (
                                <div className="text-[11px] text-emerald-700">
                                  ✓ {item.completedByName} • {formatVnDateTime(item.completedAt)}
                                </div>
                              )}
                            </div>
                          </label>
                          {isActive && (
                            <button
                              type="button"
                              onClick={() => deleteChecklistMut.mutate(item.id)}
                              className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Xóa đầu mục"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {isActive && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (newChecklistTitle.trim()) addChecklistMut.mutate();
                      }}
                      className="flex gap-2"
                    >
                      <input
                        value={newChecklistTitle}
                        onChange={(e) => setNewChecklistTitle(e.target.value)}
                        placeholder="+ Thêm đầu mục kiểm tra nhanh (VD: Kiểm tra báo giá NCC A)..."
                        className="input-field flex-1 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={addChecklistMut.isPending || !newChecklistTitle.trim()}
                        className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Thêm
                      </button>
                    </form>
                  )}
                </>
              );
            })()}
          </div>

          {/* Subtasks */}
          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-navy-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Công việc con ({task.subtasks?.length ?? 0})
                </h2>
              </div>
              {canCreateSubtask && (
                <button
                  onClick={() => {
                    setSubDeadline(toLocalDateTimeInputValue(new Date(task.currentDeadline)));
                    setShowSubtaskModal(true);
                  }}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Chia công việc con
                </button>
              )}
            </div>

            {!task.subtasks?.length ? (
              <p className="text-sm text-slate-500">Chưa có công việc con nào được tách từ công việc này.</p>
            ) : (
              <div className="space-y-3">
                {task.subtasks.map((s) => (
                  <div key={s.id} className="rounded-lg border border-slate-200 p-3.5">
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-slate-500">{s.subtaskCode}</span>
                          <span className="font-semibold text-slate-900">{s.title}</span>
                          <StatusBadge status={s.status} />
                          {s.isBorrowed && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              Mượn người
                            </span>
                          )}
                          <OverdueBadge isOverdue={s.isOverdue} isAtRisk={s.isAtRisk} />
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          Thực hiện: <span className="font-medium text-slate-700">{s.assignee.fullName}</span> • Hạn:{' '}
                          <span className="font-medium text-slate-700">{formatVnDateTime(s.currentDeadline)}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {s.assignedTo === user?.id && s.status === 'PENDING_ACCEPTANCE' && (
                          <button
                            onClick={() => subtaskActionMut.mutate({ type: 'accept', subtask: s })}
                            className="btn-primary px-2.5 py-1 text-xs"
                          >
                            Tiếp nhận
                          </button>
                        )}
                        {s.assignedTo === user?.id &&
                          ['ACCEPTED', 'IN_PROGRESS', 'REVISION_REQUIRED', 'WAITING'].includes(s.status) && (
                            <button
                              onClick={() => subtaskActionMut.mutate({ type: 'submit', subtask: s })}
                              className="btn-success px-2.5 py-1 text-xs"
                            >
                              Nộp kết quả
                            </button>
                          )}
                        {(s.reviewerId === user?.id || isLedDept || isExec) && s.status === 'SUBMITTED' && (
                          <>
                            <button
                              onClick={() => subtaskActionMut.mutate({ type: 'approve', subtask: s })}
                              className="btn-success px-2.5 py-1 text-xs"
                            >
                              Duyệt
                            </button>
                            <button
                              onClick={() => subtaskActionMut.mutate({ type: 'revise', subtask: s })}
                              className="btn-secondary px-2.5 py-1 text-xs text-orange-700"
                            >
                              Yêu cầu sửa
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="mt-2.5">
                      <ProgressBar value={s.progressPercent} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Attachments */}
          <FileAttachmentsPanel
            taskId={task.id}
            files={task.files ?? []}
            subtasks={task.subtasks ?? []}
            canUpload={isActive}
            currentUserId={user?.id}
            isManager={isExec || isLedDept}
            taskLeadName={task.mainAssignee.fullName}
            isTaskLead={isTaskLead}
            isCollaborator={isCollaborator}
            isBossOnly={isBossOnly}
            hasGroupMembers={hasGroupMembers}
          />

          {/* Comments */}
          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-navy-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Trao đổi &amp; Bình luận ({comments?.length ?? 0})
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  isConnected
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isConnected ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {isConnected ? 'Realtime' : 'Đồng bộ tự động'}
              </span>
            </div>
            <div className="space-y-3">
              {comments?.map((c) => (
                <div key={c.id} className="rounded-lg bg-slate-50 p-3.5 text-sm">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{c.author.fullName}</span>
                    <span>{formatVnDateTime(c.createdAt)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-slate-700">
                    {c.content.split(/(@[\p{L}\s]{2,36})/gu).map((part, idx) =>
                      part.startsWith('@') ? (
                        <span
                          key={idx}
                          className="rounded bg-navy-100/80 px-1 py-0.5 font-semibold text-navy-800"
                        >
                          {part}
                        </span>
                      ) : (
                        <span key={idx}>{part}</span>
                      )
                    )}
                  </p>
                </div>
              ))}
              {!comments?.length && <p className="text-sm text-slate-500">Chưa có bình luận nào.</p>}
            </div>

            <div className="relative">
              {mentionQuery !== null && mentionCandidates.length > 0 && (
                <div className="absolute bottom-full left-0 z-20 mb-1.5 w-full max-w-md rounded-xl border border-navy-200 bg-white p-1.5 shadow-xl">
                  <div className="px-2 py-1 text-[11px] font-semibold text-slate-500">
                    Gắn thẻ đồng nghiệp (gửi thông báo + Zalo Bot):
                  </div>
                  {mentionCandidates.map((emp) => (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => handlePickMention(emp)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-navy-50"
                    >
                      <span className="font-semibold text-slate-900">{emp.fullName}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {emp.employeeCode} • {emp.departments[0]?.name ?? '—'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (commentText.trim()) commentMut.mutate();
                }}
                className="flex gap-2"
              >
                <input
                  value={commentText}
                  onChange={(e) => handleCommentChange(e.target.value)}
                  placeholder="Nhập nội dung trao đổi... (Gõ @tên để nhắc đồng nghiệp)"
                  className="input-field flex-1"
                />
                <button type="submit" disabled={commentMut.isPending || !commentText.trim()} className="btn-primary">
                  Gửi
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Right sidebar metadata */}
        <div className="space-y-6">
          <div className="card p-5 space-y-4 text-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Thông tin điều phối</h2>
            <div>
              <div className="text-xs text-slate-500 mb-1">Tiến độ hoàn thành</div>
              <ProgressBar value={task.progressPercent} />
            </div>
            <div className="grid grid-cols-2 gap-y-3 text-xs">
              <span className="text-slate-500">Người giao việc:</span>
              <span className="font-medium text-slate-900">{task.creator.fullName}</span>
              <span className="text-slate-500">Phụ trách chính:</span>
              <span className="font-medium text-slate-900">{task.mainAssignee.fullName}</span>
              <span className="text-slate-500">Phòng ban:</span>
              <span className="font-medium text-slate-900">{task.assignedDepartment?.name ?? 'Cá nhân'}</span>
              <span className="text-slate-500">Bắt đầu:</span>
              <span className="font-medium text-slate-900">{formatVnDateTime(task.startDate)}</span>
              <span className="text-slate-500">Deadline gốc:</span>
              <span className="font-medium text-slate-900">{formatVnDateTime(task.originalDeadline)}</span>
              <span className="text-slate-500">Deadline hiện tại:</span>
              <span className={`font-semibold ${task.isOverdue ? 'text-rose-600' : 'text-navy-900'}`}>
                {formatVnDateTime(task.currentDeadline)}
              </span>
              {(isExec || task.createdBy === user?.id) && (task.assigneeDeclineCount30d ?? 0) > 0 && (
                <>
                  <span className="text-slate-500">Số lần từ chối (30 ngày):</span>
                  <span
                    className={`font-bold ${
                      (task.assigneeDeclineCount30d ?? 0) >= 3 ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  >
                    {task.assigneeDeclineCount30d} lần
                    {(task.assigneeDeclineCount30d ?? 0) >= 3 ? ' (Đã báo TGĐ)' : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Group Execution & Task Lead Card */}
          {(hasGroupMembers || canManageTeam) && (
            <div className="card p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-slate-500">
                  <Users className="h-4 w-4 text-navy-700" />
                  Nhóm thực hiện ({1 + collaborators.length})
                </h2>
                {canManageTeam && (
                  <button
                    type="button"
                    onClick={openEditTeamModal}
                    className="btn-secondary px-2.5 py-1 text-xs"
                  >
                    <Edit3 className="h-3 w-3" />
                    {hasGroupMembers ? 'Sửa nhóm' : 'Thêm thành viên'}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{task.mainAssignee.fullName}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                      <Crown className="h-2.5 w-2.5" />
                      Trưởng nhóm
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    {task.mainAssignee.employeeCode} • Duyệt tệp kết quả &amp; nộp lên cấp trên
                  </div>
                </div>

                {collaborators.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-500">
                      Thành viên phối hợp ({collaborators.length}):
                    </div>
                    {collaborators.map((c) => (
                      <div
                        key={c.userId}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-800">{c.user.fullName}</div>
                          <div className="text-[11px] text-slate-500">
                            {c.user.employeeCode}
                            {c.user.jobTitle ? ` • ${c.user.jobTitle}` : ''}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          Phối hợp
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Đang giao cá nhân. Cấp trên có thể bấm &ldquo;Thêm thành viên&rdquo; để lập nhóm và chọn Trưởng nhóm
                    duyệt tệp kết quả.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Weekly Recurrence Card */}
          {task.recurrence?.type === 'WEEKLY' && (
            <div className="card p-5 space-y-3 border-leaf-200 bg-leaf-50/30">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-navy-800">
                  <Repeat className="h-4 w-4 text-leaf-600" />
                  Lịch định kỳ hằng tuần
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    task.recurrence.isActive
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {task.recurrence.isActive ? 'Đang hoạt động' : 'Đang tạm dừng'}
                </span>
              </div>
              <div className="space-y-1.5 text-xs text-slate-700">
                <div>
                  <span className="text-slate-500">Ngày lặp:</span>{' '}
                  <strong className="text-slate-900">{formatWeekdaysSummary(task.recurrence.weekdays)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Giờ khởi tạo:</span>{' '}
                  <strong className="text-slate-900">{task.recurrence.startTimeVn} (Giờ VN)</strong>
                </div>
                <div>
                  <span className="text-slate-500">Kỳ kế tiếp dự kiến:</span>{' '}
                  <strong className="text-navy-800">{formatVnDateTime(task.recurrence.nextRunAt)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Số kỳ đã tự động tạo:</span>{' '}
                  <strong>{task.recurrence.generatedCount}</strong>
                </div>
              </div>
              {(isExec || task.createdBy === user?.id) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={toggleRecurrenceMut.isPending}
                    onClick={() => toggleRecurrenceMut.mutate(!task.recurrence!.isActive)}
                    className="btn-secondary flex-1 px-2.5 py-1.5 text-xs"
                  >
                    {task.recurrence.isActive ? (
                      <>
                        <PauseCircle className="h-3.5 w-3.5" />
                        Tạm dừng lặp
                      </>
                    ) : (
                      <>
                        <PlayCircle className="h-3.5 w-3.5" />
                        Bật lại lặp
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={triggerRecurrenceMut.isPending}
                    onClick={() => triggerRecurrenceMut.mutate()}
                    className="btn-primary flex-1 px-2.5 py-1.5 text-xs"
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    Tạo kỳ tiếp theo
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Extension History */}
          <div className="card p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Lịch nhắc tự động ({reminders?.length ?? 0})
            </h2>
            {!reminders?.length ? (
              <p className="text-xs text-slate-500">Chưa có lịch nhắc tự động.</p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1 text-xs">
                {reminders.map((r) => (
                  <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2">
                    <div>
                      <div className="font-semibold text-slate-800">{r.reminderType}</div>
                      <div className="text-[11px] text-slate-500">{formatVnDateTime(r.scheduledAt)}</div>
                    </div>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        r.status === 'SENT'
                          ? 'bg-emerald-100 text-emerald-700'
                          : r.status === 'SCHEDULED'
                          ? 'bg-blue-100 text-blue-700'
                          : r.status === 'FAILED'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Lịch sử gia hạn ({task.approvals?.length ?? 0})
            </h2>
            {!task.approvals?.length ? (
              <p className="text-xs text-slate-500">Chưa có yêu cầu gia hạn nào.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {task.approvals.map((a) => (
                  <div key={a.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{a.requester.fullName}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          a.status === 'APPROVED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : a.status === 'REJECTED'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {APPROVAL_STATUS_LABELS[a.status]}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-600">
                      Xin dời đến: <span className="font-medium">{formatVnDateTime(a.requestedDeadline)}</span>
                    </div>
                    {a.reason && <div className="mt-0.5 text-slate-500">Lý do: {a.reason}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Activity History */}
          <div className="card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-navy-700" />
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Lịch sử hoạt động</h2>
            </div>
            <div className="max-h-80 space-y-3 overflow-y-auto pr-1 text-xs">
              {task.history?.map((h) => (
                <div key={h.id} className="border-l-2 border-navy-200 pl-3">
                  <div className="font-semibold text-slate-800">{h.actor?.fullName ?? 'Hệ thống'}</div>
                  <div className="text-slate-600">{h.note || h.actionType}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{formatVnDateTime(h.createdAt)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <Modal open={showProgressModal} title="Cập nhật tiến độ công việc" onClose={() => setShowProgressModal(false)}>
        <div className="space-y-4">
          <div>
            <label className="label-field">Tiến độ hoàn thành: {progressVal}%</label>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={progressVal}
              onChange={(e) => setProgressVal(Number(e.target.value))}
              className="w-full accent-navy-700"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[25, 50, 75, 100].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setProgressVal(v)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                    progressVal === v
                      ? 'border-navy-700 bg-navy-700 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-navy-400'
                  }`}
                >
                  {v}%
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="label-field">Trạng thái thực hiện</label>
            <select
              value={progressStatus}
              onChange={(e) => setProgressStatus(e.target.value as 'IN_PROGRESS' | 'WAITING')}
              className="input-field"
            >
              <option value="IN_PROGRESS">Đang thực hiện (IN_PROGRESS)</option>
              <option value="WAITING">Đang chờ phụ thuộc bên ngoài (WAITING)</option>
            </select>
          </div>
          <div>
            <label className="label-field">Ghi chú tiến độ</label>
            <textarea
              rows={3}
              value={progressNote}
              onChange={(e) => setProgressNote(e.target.value)}
              placeholder="Mô tả phần đã hoàn thành hoặc vướng mắc đang chờ..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowProgressModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button onClick={() => progressMut.mutate()} disabled={progressMut.isPending} className="btn-primary">
              Lưu tiến độ
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={showSubmitModal} title="Nộp kết quả hoàn thành" onClose={() => setShowSubmitModal(false)}>
        <div className="space-y-4">
          {pendingLeadFilesCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Hiện vẫn còn <strong>{pendingLeadFilesCount} tệp kết quả</strong> của thành viên nhóm đang chờ bạn phê
                duyệt. Vui lòng duyệt hoặc yêu cầu chỉnh sửa hết các tệp đó trước khi nộp kết quả lên cấp trên.
              </span>
            </div>
          )}
          <div>
            <label className="label-field">Báo cáo kết quả thực hiện *</label>
            <textarea
              rows={4}
              value={submissionNote}
              onChange={(e) => setSubmissionNote(e.target.value)}
              placeholder="Tóm tắt kết quả hoàn thành để người giao việc nghiệm thu..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowSubmitModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => submitMut.mutate()}
              disabled={submitMut.isPending || submissionNote.trim().length < 2 || pendingLeadFilesCount > 0}
              className="btn-success"
            >
              Xác nhận nộp kết quả
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={showRevisionModal} title="Yêu cầu chỉnh sửa / làm lại" onClose={() => setShowRevisionModal(false)}>
        <div className="space-y-4">
          <div>
            <label className="label-field">Nội dung cần chỉnh sửa *</label>
            <textarea
              rows={4}
              value={revisionComment}
              onChange={(e) => setRevisionComment(e.target.value)}
              placeholder="Nêu rõ điểm chưa đạt và yêu cầu bổ sung..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowRevisionModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => revisionMut.mutate()}
              disabled={revisionMut.isPending || revisionComment.trim().length < 3}
              className="btn-danger"
            >
              Gửi yêu cầu sửa
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={showExtModal} title="Gửi yêu cầu gia hạn Deadline" onClose={() => setShowExtModal(false)}>
        <div className="space-y-4">
          <div>
            <label className="label-field">Hạn hoàn thành đề xuất mới (Giờ VN) *</label>
            <input
              type="datetime-local"
              value={extDeadline}
              onChange={(e) => setExtDeadline(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field">Lý do xin gia hạn *</label>
            <textarea
              rows={3}
              value={extReason}
              onChange={(e) => setExtReason(e.target.value)}
              placeholder="Giải trình lý do cần gia hạn để Giám đốc phê duyệt..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowExtModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => extMut.mutate()}
              disabled={extMut.isPending || extReason.trim().length < 5}
              className="btn-primary"
            >
              Gửi yêu cầu duyệt
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showSubtaskModal}
        title="Chia công việc con cho nhân viên"
        onClose={() => setShowSubtaskModal(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div>
            <label className="label-field">Tiêu đề công việc con *</label>
            <input value={subTitle} onChange={(e) => setSubTitle(e.target.value)} className="input-field" />
          </div>
          <div>
            <label className="label-field">Mô tả</label>
            <textarea rows={3} value={subDesc} onChange={(e) => setSubDesc(e.target.value)} className="input-field" />
          </div>
          <div className="rounded-xl border border-navy-100 bg-navy-50/30 p-3.5">
            <EmployeePicker
              employees={eligibleSubordinates}
              departments={departments ?? []}
              value={subAssigneeId}
              onChange={setSubAssigneeId}
              ownDepartmentIds={ownSubtaskDeptIds}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Độ ưu tiên</label>
              <select value={subPriority} onChange={(e) => setSubPriority(e.target.value as TaskPriority)} className="input-field">
                <option value="LOW">Thấp</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HIGH">Cao</option>
                <option value="URGENT">Khẩn cấp</option>
              </select>
            </div>
            <div>
              <label className="label-field">
                Hạn hoàn thành (≤ {formatVnDateTime(task.currentDeadline)}) *
              </label>
              <input
                type="datetime-local"
                value={subDeadline}
                onChange={(e) => setSubDeadline(e.target.value)}
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowSubtaskModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              onClick={() => createSubMut.mutate(false)}
              disabled={createSubMut.isPending || !subTitle || !subAssigneeId || !subDeadline}
              className="btn-primary"
            >
              Giao công việc con
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal xác nhận Mượn người khi chia công việc con */}
      <Modal
        open={!!borrowSubPrompt}
        title="Xác nhận mượn nhân sự khác phòng ban"
        onClose={() => setBorrowSubPrompt(null)}
      >
        {borrowSubPrompt && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-1">
                <p>
                  Nhân viên <strong>{borrowSubPrompt.employee.fullName}</strong> (
                  {borrowSubPrompt.employee.jobTitle ?? borrowSubPrompt.employee.employeeCode}) thuộc{' '}
                  <strong>{borrowSubPrompt.targetDepartment?.name ?? 'phòng ban khác'}</strong>.
                </p>
                <p className="text-xs text-amber-800">
                  Khi xác nhận &ldquo;Mượn người&rdquo;, hệ thống sẽ gửi thông báo ngay tới Trưởng nhóm của phòng ban bên kia:
                </p>
                <ul className="mt-1 list-disc pl-4 text-xs font-medium text-amber-900">
                  {borrowSubPrompt.targetManagers.map((m) => (
                    <li key={m.id}>
                      {m.fullName} ({m.jobTitle ?? 'Trưởng nhóm'} — {m.departmentName})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBorrowSubPrompt(null)} className="btn-secondary">
                Hủy
              </button>
              <button
                type="button"
                disabled={createSubMut.isPending}
                onClick={() => createSubMut.mutate(true)}
                className="btn-primary"
              >
                <UserCheck className="h-4 w-4" />
                Xác nhận mượn người &amp; Giao việc
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal từ chối tiếp nhận công việc kèm lý do */}
      <Modal
        open={showDeclineModal}
        title="Từ chối tiếp nhận công việc"
        onClose={() => setShowDeclineModal(false)}
      >
        <div className="space-y-4">
          {task.viewerDeclineStats && task.viewerDeclineStats.willEscalateOnNextDecline ? (
            <div className="flex items-start gap-2.5 rounded-xl border-2 border-rose-400 bg-rose-50 p-3.5 text-xs text-rose-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div className="space-y-1">
                <div className="font-bold text-rose-800">
                  CẢNH BÁO NGHIÊM TRỌNG — LẦN TỪ CHỐI THỨ {task.viewerDeclineStats.recentDeclineCount + 1} TRONG{' '}
                  {task.viewerDeclineStats.windowDays} NGÀY!
                </div>
                <p>
                  Bạn đã từ chối nhận việc <strong>{task.viewerDeclineStats.recentDeclineCount} lần</strong> trong{' '}
                  {task.viewerDeclineStats.windowDays} ngày qua. Nếu vẫn tiếp tục từ chối công việc này, hệ thống sẽ{' '}
                  <strong>gửi cảnh báo vi phạm cho bạn</strong>, thông báo cho người giao việc ({task.creator.fullName})
                  và <strong>báo cáo trực tiếp lên tài khoản Tổng Giám Đốc</strong> xem xét.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              Vui lòng ghi rõ lý do không thể nhận công việc <strong>{task.taskCode}</strong>. Hệ thống sẽ gửi thông báo
              ngay cho người giao việc ({task.creator.fullName}) để trao đổi hoặc điều phối lại.
              {task.viewerDeclineStats && task.viewerDeclineStats.recentDeclineCount > 0 && (
                <div className="mt-1.5 font-semibold text-amber-800">
                  Lưu ý: Bạn đã từ chối nhận việc {task.viewerDeclineStats.recentDeclineCount}/
                  {task.viewerDeclineStats.threshold} lần trong {task.viewerDeclineStats.windowDays} ngày qua (từ lần
                  thứ {task.viewerDeclineStats.threshold} sẽ báo cáo thẳng lên Tổng Giám Đốc).
                </div>
              )}
            </div>
          )}
          <div>
            <label className="label-field">Lý do không chấp nhận công việc *</label>
            <textarea
              rows={4}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Ví dụ: Đang phụ trách ca xử lý sự cố khẩn cấp trong khung giờ này / Thiếu thông tin định mức cần bổ sung..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowDeclineModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              type="button"
              onClick={() => declineMut.mutate(false)}
              disabled={declineMut.isPending || declineReason.trim().length < 5}
              className="btn-danger"
            >
              {declineMut.isPending ? 'Đang kiểm tra...' : 'Xác nhận từ chối'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal CẢNH BÁO CUỐI CÙNG khi từ chối lần thứ 3 trở lên (chuyển báo cáo Tổng Giám Đốc) */}
      <Modal
        open={!!declineEscalationPrompt}
        title="CẢNH BÁO — XÁC NHẬN TỪ CHỐI NHẬN VIỆC LẦN THỨ 3+"
        onClose={() => setDeclineEscalationPrompt(null)}
        maxWidth="max-w-xl"
      >
        {declineEscalationPrompt && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border-2 border-rose-500 bg-rose-50 p-4 text-sm text-rose-950">
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
              <div className="space-y-2">
                <div className="font-bold text-rose-800">
                  Bạn đang thực hiện từ chối nhận việc LẦN THỨ {declineEscalationPrompt.nextDeclineCount} trong{' '}
                  {declineEscalationPrompt.windowDays} ngày qua!
                </div>
                <p className="text-xs leading-relaxed text-rose-900">
                  Hệ thống ghi nhận bạn đã từ chối nhận việc{' '}
                  <strong>{declineEscalationPrompt.previousDeclineCount} lần</strong> trước đó. Nếu bạn vẫn cố tình xác
                  nhận từ chối công việc <strong>{task.taskCode}</strong>, hệ thống sẽ ngay lập tức:
                </p>
                <ul className="list-disc space-y-1 pl-4 text-xs font-medium text-rose-900">
                  <li>Gửi cảnh báo vi phạm từ chối nhiều lần về tài khoản &amp; Zalo của bạn.</li>
                  <li>
                    Gửi thông báo cảnh báo tới người giao việc: <strong>{declineEscalationPrompt.creatorName}</strong>.
                  </li>
                  <li>
                    <strong>
                      Gửi báo cáo trực tiếp lên tài khoản &amp; Zalo của Tổng Giám Đốc (
                      {declineEscalationPrompt.ceoUsers.map((c) => c.fullName).join(', ') || 'Ban điều hành'})
                    </strong>{' '}
                    để xem xét và chỉ đạo.
                  </li>
                </ul>
              </div>
            </div>

            {declineEscalationPrompt.recentDeclines.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="mb-1.5 font-semibold text-slate-700">
                  Các lần từ chối gần đây của bạn ({declineEscalationPrompt.windowDays} ngày):
                </div>
                <ul className="space-y-1 text-slate-600">
                  {declineEscalationPrompt.recentDeclines.map((d, idx) => (
                    <li key={`${d.taskId}-${idx}`} className="truncate">
                      • <span className="font-mono font-semibold">{d.taskCode}</span> — {d.taskTitle} (
                      {formatVnDateTime(d.createdAt)})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeclineEscalationPrompt(null)}
                className="btn-primary"
              >
                <CheckCircle className="h-4 w-4" />
                Hủy — Quay lại tiếp nhận việc
              </button>
              <button
                type="button"
                disabled={declineMut.isPending}
                onClick={() => declineMut.mutate(true)}
                className="btn-danger"
              >
                <XCircle className="h-4 w-4" />
                {declineMut.isPending ? 'Đang gửi báo cáo...' : 'Vẫn từ chối (Báo cáo Tổng Giám Đốc)'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={showTeamModal}
        title="Điều chỉnh nhóm thực hiện & Trưởng nhóm công việc"
        onClose={() => setShowTeamModal(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <TeamMembersPicker
            employees={eligibleSubordinates}
            departments={departments ?? []}
            memberIds={editTeamMemberIds}
            leadUserId={editTeamLeadId}
            onChange={({ memberIds, leadUserId }) => {
              setEditTeamMemberIds(memberIds);
              setEditTeamLeadId(leadUserId);
            }}
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowTeamModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              type="button"
              onClick={() => updateTeamMut.mutate()}
              disabled={updateTeamMut.isPending || editTeamMemberIds.length === 0 || !editTeamLeadId}
              className="btn-primary"
            >
              <Users className="h-4 w-4" />
              {updateTeamMut.isPending ? 'Đang lưu...' : 'Lưu nhóm thực hiện'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Chuyển giao nhanh 1 công việc */}
      <Modal
        open={showHandoverModal}
        title={`Chuyển giao công việc ${task.taskCode}`}
        onClose={() => setShowHandoverModal(false)}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-navy-200 bg-navy-50/50 p-3 text-xs text-navy-900">
            Chuyển người phụ trách chính từ <strong>{task.mainAssignee.fullName}</strong> sang nhân sự khác (lưu lịch
            sử chuyển giao và tự động chuyển lịch nhắc hạn).
          </div>
          <div>
            <label className="label-field">Nhân sự tiếp nhận bàn giao *</label>
            <select
              value={handoverToUserId}
              onChange={(e) => setHandoverToUserId(e.target.value)}
              className="input-field"
            >
              <option value="">-- Chọn nhân sự tiếp nhận --</option>
              {eligibleSubordinates
                .filter((emp) => emp.id !== task.mainAssigneeId)
                .map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.employeeCode}) — {emp.departments[0]?.name ?? '—'}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="label-field">Lý do chuyển giao *</label>
            <select
              value={handoverReasonType}
              onChange={(e) => setHandoverReasonType(e.target.value as HandoverReasonType)}
              className="input-field"
            >
              <option value="LEAVE">Nghỉ phép</option>
              <option value="RESIGNED">Nghỉ việc / Bàn giao</option>
              <option value="ABSENT">Vắng mặt / Công tác</option>
              <option value="OVERLOAD_REBALANCE">Điều phối giảm tải (Quá tải)</option>
              <option value="OTHER">Lý do khác</option>
            </select>
          </div>
          <div>
            <label className="label-field">Ghi chú bàn giao *</label>
            <textarea
              rows={3}
              value={handoverReasonNote}
              onChange={(e) => setHandoverReasonNote(e.target.value)}
              placeholder="Ví dụ: Nhân sự nghỉ phép 3 ngày, chuyển giao xử lý tiếp để kịp hạn..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowHandoverModal(false)} className="btn-secondary">
              Hủy
            </button>
            <button
              type="button"
              onClick={() => singleHandoverMut.mutate()}
              disabled={singleHandoverMut.isPending || !handoverToUserId || handoverReasonNote.trim().length < 3}
              className="btn-primary"
            >
              <ArrowLeftRight className="h-4 w-4" />
              {singleHandoverMut.isPending ? 'Đang chuyển giao...' : 'Xác nhận chuyển giao'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={showCancelModal}
        title="Xác nhận hủy công việc"
        message={`Bạn chắc chắn muốn hủy công việc ${task.taskCode} ("${task.title}")? Toàn bộ lịch nhắc tự động đang chờ sẽ bị hủy.`}
        confirmLabel="Xác nhận hủy việc"
        isPending={cancelMut.isPending}
        onCancel={() => setShowCancelModal(false)}
        onConfirm={() => cancelMut.mutate()}
      />
    </div>
  );
}
