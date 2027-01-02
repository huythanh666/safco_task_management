import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckSquare,
  Download,
  GitBranch,
  Kanban,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquareCode,
  PlusCircle,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { authApi, handoversApi, notificationsApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../context/RealtimeContext';
import { RoleCode } from '../../types';
import { extractApiError, ROLE_LABELS } from '../../utils/format';
import { HierarchyBadge } from '../ui/Badges';
import { ErrorAlert, Modal } from '../ui/Feedback';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: RoleCode[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard },
  { to: '/tasks', label: 'Danh sách công việc', icon: CheckSquare },
  { to: '/subtasks', label: 'Công việc con', icon: GitBranch },
  { to: '/deadlines', label: 'Quản lý Deadline', icon: AlarmClock },
  { to: '/kanban', label: 'Bảng Kanban', icon: Kanban },
  { to: '/calendar', label: 'Lịch công việc', icon: Calendar },
  { to: '/notifications', label: 'Thông báo', icon: Bell },
  { to: '/workload', label: 'Điều phối & Chuyển giao', icon: ArrowLeftRight, roles: ['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD'] },
  { to: '/reports', label: 'Báo cáo & Hiệu suất', icon: BarChart3 },
  { to: '/departments', label: 'Phòng ban', icon: Building2 },
  { to: '/employees', label: 'Nhân sự', icon: Users },
  { to: '/zalo-settings', label: 'Tích hợp Zalo Bot', icon: MessageSquareCode, roles: ['SUPER_ADMIN', 'DIRECTOR'] },
  { to: '/login-history', label: 'Lịch sử đăng nhập', icon: KeyRound, roles: ['SUPER_ADMIN', 'DIRECTOR'] },
  { to: '/settings', label: 'Cấu hình hệ thống', icon: Settings, roles: ['SUPER_ADMIN'] },
  { to: '/audit-logs', label: 'Nhật ký kiểm toán', icon: ShieldCheck, roles: ['SUPER_ADMIN', 'DIRECTOR'] },
];

function getInitials(name?: string): string {
  if (!name) return 'SF';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppLayout() {
  const { user, logout, refreshUser, hasAnyRole } = useAuth();
  const { isConnected } = useRealtime();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // PWA install prompt handler
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  // First-login password change prompt state
  const [pwdDismissed, setPwdDismissed] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [pwdSaving, setPwdSaving] = useState(false);

  const showFirstLoginPwdModal = !!user?.mustChangePassword && !pwdDismissed;

  const handleFirstLoginChangePwd = async () => {
    setPwdErr(null);
    if (newPwd.length < 8) {
      setPwdErr('Mật khẩu mới tối thiểu 8 ký tự.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdErr('Mật khẩu xác nhận không khớp.');
      return;
    }
    setPwdSaving(true);
    try {
      await authApi.changePassword(curPwd, newPwd);
      setPwdDismissed(true);
      await refreshUser();
      await logout();
      navigate('/login');
    } catch (e) {
      setPwdErr(extractApiError(e));
    } finally {
      setPwdSaving(false);
    }
  };

  const { data: notifSummary } = useQuery({
    queryKey: ['notifications', 'header'],
    queryFn: () => notificationsApi.list({ page: 1, limit: 1, unreadOnly: true }),
    refetchInterval: 10000,
    enabled: !!user,
  });

  const unreadCount = notifSummary?.unreadCount ?? 0;
  const canCreateTask = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']);
  const { data: workloadBadge } = useQuery({
    queryKey: ['workload', 'sidebar-badge'],
    queryFn: () => handoversApi.workloadOverview(),
    refetchInterval: 30000,
    enabled: !!user && canCreateTask,
  });
  const overloadedCount = workloadBadge?.summary.overloadedCount ?? 0;
  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || hasAnyRole(item.roles));

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-100">
      {/* Brand Header with Official SAFCO Logo */}
      <div className="flex items-center justify-between border-b border-navy-800 px-4 py-3.5">
        <Link to="/" className="flex flex-1 items-center gap-2.5" onClick={() => setSidebarOpen(false)}>
          <div className="flex w-full items-center justify-center rounded-xl bg-white px-3 py-2 shadow-sm">
            <img
              src="/safco-logo.png"
              alt="SAFCO Fine Foods"
              className="h-8 w-auto object-contain"
            />
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="ml-2 rounded-lg p-1 text-navy-200 hover:bg-navy-800 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {canCreateTask && (
        <div className="px-4 pt-4">
          <Link
            to="/tasks/new"
            onClick={() => setSidebarOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-leaf-500 px-3 py-2.5 text-sm font-semibold text-white shadow-md shadow-navy-950/20 transition hover:bg-leaf-600"
          >
            <PlusCircle className="h-4 w-4" />
            Giao việc mới
          </Link>
        </div>
      )}

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'border-l-4 border-leaf-400 bg-navy-800 pl-2 text-white shadow-sm'
                    : 'text-navy-100/85 hover:bg-navy-800/70 hover:text-white'
                }`
              }
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </span>
              {item.to === '/notifications' && unreadCount > 0 && (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
              {item.to === '/workload' && overloadedCount > 0 && (
                <span
                  className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white"
                  title={`${overloadedCount} nhân sự đang quá tải (>10 việc)`}
                >
                  {overloadedCount}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-navy-800 p-3">
        <Link
          to="/profile"
          onClick={() => setSidebarOpen(false)}
          className="flex items-center gap-3 rounded-lg px-2.5 py-2 transition hover:bg-navy-800"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-leaf-500/20 text-xs font-bold text-leaf-300 ring-1 ring-leaf-400/40">
            {getInitials(user?.fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{user?.fullName}</div>
            <div className="truncate text-xs text-navy-200">
              {user?.jobTitle ?? user?.roles.map((r) => ROLE_LABELS[r]).join(', ')}
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-navy-200 transition hover:bg-navy-800 hover:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          Đăng xuất
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6FAF7]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 print:hidden lg:fixed lg:inset-y-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex print:hidden lg:hidden">
          <div className="fixed inset-0 bg-navy-950/60 backdrop-blur-xs" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-50 w-64 max-w-[82vw]">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64 print:pl-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-navy-100 bg-white/95 px-4 backdrop-blur-xs print:hidden sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-navy-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <img src="/safco-favicon.png?v=2" alt="SAFCO" className="h-5 w-5 lg:hidden" />
              <span>
                Hệ thống Quản lý Giao việc <span className="font-semibold text-navy-800">SAFCO Fine Foods</span>
                <span className="hidden md:inline"> • Múi giờ Việt Nam (UTC+7)</span>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            {installPrompt && (
              <button
                type="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-leaf-300 bg-leaf-50 px-2.5 py-1 text-[11px] font-semibold text-leaf-800 hover:bg-leaf-100"
                title="Cài đặt SAFCO Giao Việc ra màn hình chính như ứng dụng di động"
              >
                <Download className="h-3 w-3" />
                <span className="hidden sm:inline">Cài App</span>
              </button>
            )}
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium md:inline-flex ${
                isConnected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
              }`}
              title={isConnected ? 'Kết nối cập nhật trực tiếp (Realtime SSE) đang hoạt động' : 'Đang kết nối lại Realtime...'}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              {isConnected ? 'Trực tuyến' : 'Đang kết nối...'}
            </span>
            <Link
              to="/notifications"
              className="relative rounded-lg p-2 text-slate-600 transition hover:bg-navy-50 hover:text-navy-800"
              title="Trung tâm thông báo"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>
            <Link
              to="/profile"
              className="hidden items-center gap-2 rounded-lg border border-navy-100 bg-navy-50/40 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-navy-300 hover:bg-navy-50 sm:flex"
            >
              <span className="font-mono text-navy-700">{user?.employeeCode}</span>
              <span className="text-slate-300">|</span>
              <span className="font-semibold text-slate-900">{user?.fullName}</span>
              {user?.hierarchyLevel && <HierarchyBadge level={user.hierarchyLevel} />}
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 pb-20 sm:p-6 lg:pb-6 print:p-0">
          <Outlet />
        </main>
      </div>

      {/* Mobile 1-Hand Bottom Navigation Bar (PWA friendly) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-navy-100 bg-white/95 px-1 backdrop-blur-xs print:hidden lg:hidden">
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
              isActive ? 'text-navy-800 font-bold' : 'text-slate-500'
            }`
          }
        >
          <LayoutDashboard className="h-5 w-5" />
          <span>Tổng quan</span>
        </NavLink>
        <NavLink
          to="/tasks"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
              isActive ? 'text-navy-800 font-bold' : 'text-slate-500'
            }`
          }
        >
          <CheckSquare className="h-5 w-5" />
          <span>Công việc</span>
        </NavLink>
        {canCreateTask && (
          <Link
            to="/tasks/new"
            className="flex flex-col items-center gap-0.5 -mt-4"
            aria-label="Giao việc mới"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-leaf-500 text-white shadow-lg ring-4 ring-white">
              <PlusCircle className="h-6 w-6" />
            </span>
            <span className="text-[10px] font-semibold text-navy-900">Giao việc</span>
          </Link>
        )}
        <NavLink
          to="/kanban"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
              isActive ? 'text-navy-800 font-bold' : 'text-slate-500'
            }`
          }
        >
          <Kanban className="h-5 w-5" />
          <span>Kanban</span>
        </NavLink>
        <NavLink
          to="/notifications"
          className={({ isActive }) =>
            `relative flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
              isActive ? 'text-navy-800 font-bold' : 'text-slate-500'
            }`
          }
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
          <span>Thông báo</span>
        </NavLink>
      </nav>

      {/* First-Login / Post-Reset Password Change Modal */}
      <Modal
        open={showFirstLoginPwdModal}
        title="Đổi mật khẩu bảo mật lần đầu"
        onClose={() => setPwdDismissed(true)}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Tài khoản <strong>{user?.email}</strong> đang sử dụng mật khẩu mặc định / tạm thời. Vui lòng đổi sang mật
              khẩu cá nhân (tối thiểu 8 ký tự) để bảo vệ dữ liệu công việc.
            </span>
          </div>
          {pwdErr && <ErrorAlert message={pwdErr} />}
          <div>
            <label className="label-field">Mật khẩu hiện tại *</label>
            <input
              type="password"
              value={curPwd}
              onChange={(e) => setCurPwd(e.target.value)}
              placeholder="VD: Safco@2027"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field">Mật khẩu mới (tối thiểu 8 ký tự) *</label>
            <input
              type="password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="••••••••"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field">Xác nhận mật khẩu mới *</label>
            <input
              type="password"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              placeholder="••••••••"
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPwdDismissed(true)} className="btn-secondary">
              Để sau
            </button>
            <button
              type="button"
              onClick={handleFirstLoginChangePwd}
              disabled={pwdSaving || !curPwd || newPwd.length < 8}
              className="btn-primary"
            >
              {pwdSaving ? 'Đang cập nhật...' : 'Đổi mật khẩu ngay'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
