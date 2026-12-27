import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckSquare,
  GitBranch,
  Kanban,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareCode,
  PlusCircle,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { notificationsApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { RoleCode } from '../../types';
import { ROLE_LABELS } from '../../utils/format';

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
  { to: '/reports', label: 'Báo cáo & Hiệu suất', icon: BarChart3 },
  { to: '/departments', label: 'Phòng ban', icon: Building2 },
  { to: '/employees', label: 'Nhân sự', icon: Users },
  { to: '/zalo-settings', label: 'Tích hợp Zalo Bot', icon: MessageSquareCode, roles: ['SUPER_ADMIN', 'DIRECTOR'] },
  { to: '/settings', label: 'Cấu hình hệ thống', icon: Settings, roles: ['SUPER_ADMIN'] },
  { to: '/audit-logs', label: 'Nhật ký kiểm toán', icon: ShieldCheck, roles: ['SUPER_ADMIN', 'DIRECTOR'] },
];

export function AppLayout() {
  const { user, logout, hasAnyRole } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const { data: notifSummary } = useQuery({
    queryKey: ['notifications', 'header'],
    queryFn: () => notificationsApi.list({ page: 1, limit: 1, unreadOnly: true }),
    refetchInterval: 30000,
    enabled: !!user,
  });

  const unreadCount = notifSummary?.unreadCount ?? 0;
  const canCreateTask = hasAnyRole(['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']);

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || hasAnyRole(item.roles));

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-navy-800 px-5 py-4">
        <Link to="/" className="flex items-center gap-2.5" onClick={() => setSidebarOpen(false)}>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 font-bold text-white shadow">
            SF
          </div>
          <div>
            <div className="text-sm font-bold tracking-wide text-white">SAFCO GIAO VIỆC</div>
            <div className="text-[11px] text-navy-300">Enterprise Task Portal</div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1 text-navy-300 hover:bg-navy-800 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {canCreateTask && (
        <div className="px-4 pt-4">
          <Link
            to="/tasks/new"
            onClick={() => setSidebarOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2.5 text-sm font-semibold text-white shadow transition hover:bg-emerald-600"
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
                    ? 'bg-navy-700 text-white shadow-sm'
                    : 'text-navy-200 hover:bg-navy-800 hover:text-white'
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
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-navy-800 p-3">
        <Link
          to="/profile"
          onClick={() => setSidebarOpen(false)}
          className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-navy-800"
        >
          <UserCircle className="h-8 w-8 shrink-0 text-navy-300" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{user?.fullName}</div>
            <div className="truncate text-xs text-navy-300">
              {user?.roles.map((r) => ROLE_LABELS[r]).join(', ')}
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-navy-200 hover:bg-navy-800 hover:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          Đăng xuất
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:fixed lg:inset-y-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-50 w-64 max-w-[80vw]">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-xs text-slate-500">
              Công ty Cổ phần Thực phẩm <span className="font-semibold text-navy-900">SAFCO</span> • Múi giờ Việt Nam (UTC+7)
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              to="/notifications"
              className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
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
              className="hidden items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:flex"
            >
              <span>{user?.employeeCode}</span>
              <span className="text-slate-300">|</span>
              <span>{user?.fullName}</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
