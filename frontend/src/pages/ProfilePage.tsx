import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi, usersApi } from '../api/endpoints';
import { RoleBadge } from '../components/ui/Badges';
import { ErrorAlert } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../utils/format';

export function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const updateMut = useMutation({
    mutationFn: () => usersApi.updateProfile({ fullName, phone: phone || null }),
    onSuccess: async () => {
      await refreshUser();
      setProfileMsg('Đã cập nhật hồ sơ cá nhân thành công.');
    },
  });

  const pwdMut = useMutation({
    mutationFn: () => authApi.changePassword(currentPassword, newPassword),
    onSuccess: async () => {
      await logout();
      navigate('/login');
    },
    onError: (e) => setPwdErr(extractApiError(e)),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Hồ sơ Cá nhân</h1>
        <p className="text-sm text-slate-500">Quản lý thông tin liên hệ và bảo mật mật khẩu đăng nhập</p>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <div className="text-base font-bold text-slate-900">{user?.fullName}</div>
            <div className="text-xs text-slate-500">
              {user?.employeeCode} • {user?.email}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {user?.roles.map((r) => (
              <RoleBadge key={r} role={r} />
            ))}
          </div>
        </div>

        {profileMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {profileMsg}
          </div>
        )}
        {updateMut.error && <ErrorAlert message={extractApiError(updateMut.error)} />}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label-field">Họ và tên</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-field" />
          </div>
          <div>
            <label className="label-field">Số điện thoại</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input-field" />
          </div>
        </div>
        <div className="flex justify-end">
          <button onClick={() => updateMut.mutate()} disabled={updateMut.isPending} className="btn-primary">
            Lưu thông tin
          </button>
        </div>
      </div>

      <div className="card p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Đổi mật khẩu</h2>
        {pwdErr && <ErrorAlert message={pwdErr} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label-field">Mật khẩu hiện tại</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-field">Mật khẩu mới (tối thiểu 8 ký tự)</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input-field"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            onClick={() => pwdMut.mutate()}
            disabled={pwdMut.isPending || !currentPassword || newPassword.length < 8}
            className="btn-danger"
          >
            Đổi mật khẩu & Đăng xuất
          </button>
        </div>
      </div>
    </div>
  );
}
