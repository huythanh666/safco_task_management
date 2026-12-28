import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCircle2, ClipboardList, MessageSquare, X, XCircle } from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL, ensureFreshAccessToken, tokenStorage } from '../api/client';
import { TaskCommentItem } from '../types';
import { useAuth } from './AuthContext';

interface RealtimeContextValue {
  isConnected: boolean;
  lastEventAt: string | null;
}

interface RealtimeToast {
  id: string;
  kind: 'comment' | 'assigned' | 'accepted' | 'declined' | 'updated';
  title: string;
  body: string;
  taskId?: number;
}

interface RealtimePayload {
  taskId?: number;
  taskCode?: string;
  taskTitle?: string;
  actorId?: number;
  actorName?: string;
  summary?: string;
  status?: string;
  action?: string;
  comment?: TaskCommentItem;
  commentId?: number;
  emittedAt?: string;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  isConnected: false,
  lastEventAt: null,
});

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [isConnected, setIsConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [toasts, setToasts] = useState<RealtimeToast[]>([]);
  const [tokenVersion, setTokenVersion] = useState(0);

  const esRef = useRef<EventSource | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryDelayRef = useRef<number>(2000);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<RealtimeToast, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6500);
    },
    []
  );

  useEffect(() => {
    const onTokenUpdated = () => setTokenVersion((v) => v + 1);
    window.addEventListener('safco:token-updated', onTokenUpdated);
    return () => window.removeEventListener('safco:token-updated', onTokenUpdated);
  }, []);

  useEffect(() => {
    const cleanup = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      setIsConnected(false);
    };

    if (!user) {
      cleanup();
      return;
    }

    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      const token = tokenStorage.getAccess();
      if (!token) {
        setIsConnected(false);
        return;
      }

      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }

      const url = `${API_BASE_URL}/realtime/stream?token=${encodeURIComponent(token)}`;
      const es = new EventSource(url, { withCredentials: true });
      esRef.current = es;

      const parsePayload = (ev: MessageEvent): RealtimePayload | null => {
        try {
          return JSON.parse(ev.data) as RealtimePayload;
        } catch {
          return null;
        }
      };

      const invalidateGlobalLists = (taskId?: number) => {
        if (taskId) {
          qc.invalidateQueries({ queryKey: ['tasks', taskId] });
          qc.invalidateQueries({ queryKey: ['tasks', taskId, 'comments'] });
          qc.invalidateQueries({ queryKey: ['tasks', taskId, 'reminders'] });
        }
        qc.invalidateQueries({ queryKey: ['tasks'] });
        qc.invalidateQueries({ queryKey: ['subtasks'] });
        qc.invalidateQueries({ queryKey: ['notifications'] });
        qc.invalidateQueries({ queryKey: ['reports'] });
        qc.invalidateQueries({ queryKey: ['deadlines'] });
      };

      es.addEventListener('connected', () => {
        retryDelayRef.current = 2000;
        setIsConnected(true);
        setLastEventAt(new Date().toISOString());
      });

      es.addEventListener('comment:created', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data || !data.taskId) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());

        // Optimistically inject new comment into cache for instant chat-like update
        if (data.comment) {
          qc.setQueryData<TaskCommentItem[]>(['tasks', data.taskId, 'comments'], (old) => {
            if (!old) return [data.comment!];
            if (old.some((c) => c.id === data.comment!.id)) return old;
            return [...old, data.comment!];
          });
        }
        qc.invalidateQueries({ queryKey: ['tasks', data.taskId, 'comments'] });
        qc.invalidateQueries({ queryKey: ['tasks', data.taskId] });
        qc.invalidateQueries({ queryKey: ['notifications'] });

        if (data.actorId !== user.id) {
          pushToast({
            kind: 'comment',
            title: `Bình luận mới • ${data.taskCode ?? `#${data.taskId}`}`,
            body: `${data.actorName ?? 'Đồng nghiệp'}: ${data.comment?.content?.slice(0, 120) ?? ''}`,
            taskId: data.taskId,
          });
        }
      });

      es.addEventListener('comment:updated', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data || !data.taskId) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());
        qc.invalidateQueries({ queryKey: ['tasks', data.taskId, 'comments'] });
      });

      es.addEventListener('comment:deleted', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data || !data.taskId) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());
        if (data.commentId) {
          qc.setQueryData<TaskCommentItem[]>(['tasks', data.taskId, 'comments'], (old) =>
            old ? old.filter((c) => c.id !== data.commentId) : old
          );
        }
        qc.invalidateQueries({ queryKey: ['tasks', data.taskId, 'comments'] });
      });

      es.addEventListener('task:assigned', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());
        invalidateGlobalLists(data.taskId);

        if (data.actorId !== user.id) {
          pushToast({
            kind: 'assigned',
            title: `Công việc mới • ${data.taskCode ?? ''}`,
            body: data.summary ?? `${data.actorName ?? 'Cấp trên'} vừa giao việc mới cho bạn`,
            taskId: data.taskId,
          });
        }
      });

      es.addEventListener('task:accepted', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());
        invalidateGlobalLists(data.taskId);

        if (data.actorId !== user.id) {
          pushToast({
            kind: 'accepted',
            title: `Đã tiếp nhận công việc • ${data.taskCode ?? ''}`,
            body: data.summary ?? `${data.actorName ?? 'Nhân viên'} đã xác nhận nhận việc`,
            taskId: data.taskId,
          });
        }
      });

      es.addEventListener('task:declined', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());
        invalidateGlobalLists(data.taskId);

        if (data.actorId !== user.id) {
          pushToast({
            kind: 'declined',
            title: `Từ chối tiếp nhận • ${data.taskCode ?? ''}`,
            body: data.summary ?? `${data.actorName ?? 'Nhân viên'} đã từ chối nhận việc`,
            taskId: data.taskId,
          });
        }
      });

      es.addEventListener('task:updated', (ev) => {
        const data = parsePayload(ev as MessageEvent);
        if (!data) return;
        setLastEventAt(data.emittedAt ?? new Date().toISOString());
        invalidateGlobalLists(data.taskId);

        if (data.actorId !== user.id && data.summary) {
          pushToast({
            kind: 'updated',
            title: `Cập nhật công việc • ${data.taskCode ?? ''}`,
            body: data.summary,
            taskId: data.taskId,
          });
        }
      });

      es.onerror = () => {
        setIsConnected(false);
        es.close();
        if (esRef.current === es) {
          esRef.current = null;
        }
        if (!cancelled) {
          const delay = retryDelayRef.current;
          retryDelayRef.current = Math.min(delay * 1.8, 15000);
          retryTimerRef.current = window.setTimeout(async () => {
            if (cancelled) return;
            // Attempt silent token refresh in case accessToken expired before reconnecting SSE
            await ensureFreshAccessToken().catch(() => null);
            if (!cancelled) connect();
          }, delay);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [user, tokenVersion, qc, pushToast]);

  return (
    <RealtimeContext.Provider value={{ isConnected, lastEventAt }}>
      {children}

      {/* Floating Realtime Toast Notifications */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 sm:bottom-5 sm:right-5">
          {toasts.map((t) => {
            const Icon =
              t.kind === 'comment'
                ? MessageSquare
                : t.kind === 'assigned'
                ? ClipboardList
                : t.kind === 'accepted'
                ? CheckCircle2
                : t.kind === 'declined'
                ? XCircle
                : Bell;

            const accentClass =
              t.kind === 'comment'
                ? 'border-l-navy-600 bg-white'
                : t.kind === 'assigned'
                ? 'border-l-leaf-500 bg-white'
                : t.kind === 'accepted'
                ? 'border-l-emerald-500 bg-white'
                : t.kind === 'declined'
                ? 'border-l-rose-500 bg-white'
                : 'border-l-sky-500 bg-white';

            const iconColor =
              t.kind === 'comment'
                ? 'text-navy-700 bg-navy-50'
                : t.kind === 'assigned'
                ? 'text-leaf-700 bg-leaf-50'
                : t.kind === 'accepted'
                ? 'text-emerald-700 bg-emerald-50'
                : t.kind === 'declined'
                ? 'text-rose-700 bg-rose-50'
                : 'text-sky-700 bg-sky-50';

            return (
              <div
                key={t.id}
                className={`pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 border-l-4 p-3.5 shadow-xl transition hover:shadow-2xl ${accentClass}`}
              >
                <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconColor}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dismissToast(t.id);
                    if (t.taskId) navigate(`/tasks/${t.taskId}`);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate text-xs font-bold text-slate-900">{t.title}</div>
                  <div className="mt-0.5 line-clamp-2 text-xs text-slate-600">{t.body}</div>
                  {t.taskId && (
                    <div className="mt-1 text-[11px] font-semibold text-navy-700">
                      Bấm để xem ngay →
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Đóng thông báo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
