import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Mail, Shield } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ErrorAlert } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../utils/format';

const loginSchema = z.object({
  email: z.string().email('Vui lòng nhập email hợp lệ'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự'),
});

type LoginForm = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { label: 'LÊ HOÀNG GIANG (SSS)', email: 'lehoanggiang@safco.vn' },
  { label: 'TỐNG PHƯỚC THÀNH (SS)', email: 'tongphuocthanh@safco.vn' },
  { label: 'NG. THỊ NGUYÊN ĐOAN (S - KT)', email: 'nguyenthinhuyendoan@safco.vn' },
  { label: 'PHAN THỊ MỘNG AN (S - KD)', email: 'phanthimongan@safco.vn' },
  { label: 'NGUYỄN HUY THÀNH (IT)', email: 'nguyenhuythanh@safco.vn' },
  { label: 'Admin Hệ thống', email: 'admin@safco.vn' },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginForm) => {
    setError(null);
    try {
      await login(values.email, values.password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(extractApiError(err, 'Đăng nhập thất bại. Vui lòng kiểm tra thông tin.'));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-slate-900 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-lg font-bold text-white shadow">
            SF
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">SAFCO Giao Việc</h1>
          <p className="mt-1 text-sm text-slate-500">Hệ thống Quản lý Giao việc & Tiến độ Doanh nghiệp</p>
        </div>

        {error && (
          <div className="mb-4">
            <ErrorAlert message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="label-field">Email công ty</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="email"
                {...register('email')}
                placeholder="name@safco.vn"
                className="input-field pl-9"
              />
            </div>
            {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
          </div>

          <div>
            <label className="label-field">Mật khẩu</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="password"
                {...register('password')}
                placeholder="••••••••"
                className="input-field pl-9"
              />
            </div>
            {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>}
          </div>

          <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-2.5">
            {isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập hệ thống'}
          </button>
        </form>

        {import.meta.env.DEV && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Shield className="h-3.5 w-3.5 text-navy-700" />
              Điền nhanh tài khoản thử nghiệm (Dev):
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setValue('email', acc.email);
                    setValue('password', 'Safco@2026');
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:border-navy-400 hover:bg-navy-50"
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
