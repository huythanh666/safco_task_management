import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { LoadingState } from './components/ui/Feedback';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { CalendarPage } from './pages/CalendarPage';
import { CreateTaskPage } from './pages/CreateTaskPage';
import { DashboardPage } from './pages/DashboardPage';
import { DeadlinesPage } from './pages/DeadlinesPage';
import { DepartmentsPage } from './pages/DepartmentsPage';
import { EditTaskPage } from './pages/EditTaskPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { KanbanPage } from './pages/KanbanPage';
import { LoginHistoryPage } from './pages/LoginHistoryPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ProfilePage } from './pages/ProfilePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SubtasksPage } from './pages/SubtasksPage';
import { TaskDetailPage } from './pages/TaskDetailPage';
import { TaskListPage } from './pages/TaskListPage';
import { WorkloadHandoverPage } from './pages/WorkloadHandoverPage';
import { ZaloSettingsPage } from './pages/ZaloSettingsPage';
import { RoleCode } from './types';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 3000,
      refetchOnWindowFocus: true,
    },
  },
});

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: RoleCode[] }) {
  const { user, isLoading, hasAnyRole } = useAuth();
  if (isLoading) return <LoadingState label="Đang xác thực phiên làm việc..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !hasAnyRole(roles)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <RealtimeProvider>
            <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="/tasks" element={<TaskListPage />} />
              <Route
                path="/tasks/new"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']}>
                    <CreateTaskPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/tasks/:id" element={<TaskDetailPage />} />
              <Route
                path="/tasks/:id/edit"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']}>
                    <EditTaskPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/subtasks" element={<SubtasksPage />} />
              <Route
                path="/workload"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN', 'DIRECTOR', 'DEPARTMENT_LEAD']}>
                    <WorkloadHandoverPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/departments" element={<DepartmentsPage />} />
              <Route path="/employees" element={<EmployeesPage />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/kanban" element={<KanbanPage />} />
              <Route path="/deadlines" element={<DeadlinesPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN']}>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/zalo-settings"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN', 'DIRECTOR']}>
                    <ZaloSettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/login-history"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN', 'DIRECTOR']}>
                    <LoginHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audit-logs"
                element={
                  <ProtectedRoute roles={['SUPER_ADMIN', 'DIRECTOR']}>
                    <AuditLogsPage />
                  </ProtectedRoute>
                }
              />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </RealtimeProvider>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
