import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, Shield, User } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { authApi } from '../api/endpoints';
import { ErrorAlert, Modal } from '../components/ui/Feedback';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../utils/format';

const loginSchema = z.object({
  email: z.string().min(2, 'Vui lòng nhập tên đăng nhập').trim(),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự'),
});

type LoginForm = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { label: 'LÊ HOÀNG GIANG', tag: 'Ban điều hành', email: 'lehoanggiang' },
  { label: 'TỐNG PHƯỚC THÀNH', tag: 'Quản lý', email: 'tongphuocthanh' },
  { label: 'NG. THỊ NGUYÊN ĐOAN', tag: 'Trưởng nhóm • KT', email: 'nguyenthinguyendoan' },
  { label: 'PHAN THỊ MỘNG AN', tag: 'Trưởng nhóm • KD', email: 'phanthimongan' },
  { label: 'NGUYỄN HUY THÀNH', tag: 'Nhân viên • IT', email: 'nguyenhuythanh' },
  { label: 'Admin Hệ thống', tag: 'Quản trị viên', email: 'admin' },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Forgot password via Zalo Bot OTP modal state
  const [showForgot, setShowForgot] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'verify' | 'done'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPwd, setForgotNewPwd] = useState('');
  const [forgotConfirmPwd, setForgotConfirmPwd] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotErr, setForgotErr] = useState<string | null>(null);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);

  const handleRequestOtp = async () => {
    setForgotErr(null);
    setForgotBusy(true);
    try {
      const res = await authApi.forgotPasswordRequest(forgotEmail.trim());
      setForgotMsg(res.message);
      setForgotStep('verify');
    } catch (e) {
      setForgotErr(extractApiError(e));
    } finally {
      setForgotBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setForgotErr(null);
    if (forgotNewPwd !== forgotConfirmPwd) {
      setForgotErr('Mật khẩu xác nhận không khớp.');
      return;
    }
    setForgotBusy(true);
    try {
      const res = await authApi.forgotPasswordVerify({
        email: forgotEmail.trim(),
        otp: forgotOtp.trim(),
        newPassword: forgotNewPwd,
      });
      setForgotMsg(res.message);
      setForgotStep('done');
      setValue('email', forgotEmail.trim());
      setValue('password', '');
    } catch (e) {
      setForgotErr(extractApiError(e));
    } finally {
      setForgotBusy(false);
    }
  };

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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
      <div className="w-full max-w-md rounded-2xl border border-navy-100/20 bg-white p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <img
            src="/safco-logo.png"
            alt="SAFCO Fine Foods"
            className="mx-auto h-14 w-auto object-contain"
          />
          <h1 className="mt-4 text-lg font-bold text-navy-900">Hệ thống Quản lý Giao việc</h1>
          <p className="mt-1 text-xs text-slate-500">
            Điều phối công việc, theo dõi deadline &amp; nhắc việc tự động qua Zalo Bot
          </p>
        </div>

        {error && (
          <div className="mb-4">
            <ErrorAlert message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="label-field">Tên đăng nhập</label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                {...register('email')}
                placeholder="VD: nguyenhuythanh"
                autoComplete="username"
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
                type={showPassword ? 'text' : 'password'}
                {...register('password')}
                placeholder="••••••••"
                className="input-field pl-9 pr-9"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-navy-700"
                tabIndex={-1}
                title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>}
          </div>

          <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-2.5">
            {isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập hệ thống'}
          </button>

          <div className="text-center">
            <button
              type="button"
              onClick={() => {
                setForgotStep('request');
                setForgotErr(null);
                setForgotMsg(null);
                setForgotOtp('');
                setForgotNewPwd('');
                setForgotConfirmPwd('');
                setShowForgot(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-700 hover:text-navy-900 hover:underline"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Quên mật khẩu? Nhận mã OTP qua Zalo Bot
            </button>
          </div>
        </form>

        {import.meta.env.DEV && (
          <div className="mt-6 rounded-xl border border-navy-100 bg-navy-50/50 p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-navy-800">
              <Shield className="h-3.5 w-3.5 text-leaf-600" />
              Điền nhanh tài khoản thử nghiệm (Dev):
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setValue('email', acc.email);
                    setValue('password', 'Safco@2027');
                  }}
                  className="flex flex-col rounded-lg border border-navy-100 bg-white px-2.5 py-1.5 text-left transition hover:border-leaf-500 hover:bg-leaf-50/50"
                >
                  <span className="truncate text-xs font-semibold text-slate-800">{acc.label}</span>
                  <span className="text-[10px] font-medium text-navy-700">{acc.tag}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Modal Quên mật khẩu qua OTP Zalo Bot */}
      <Modal
        open={showForgot}
        title="Đặt lại mật khẩu qua OTP Zalo Bot"
        onClose={() => setShowForgot(false)}
      >
        <div className="space-y-4">
          {forgotErr && <ErrorAlert message={forgotErr} />}
          {forgotMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{forgotMsg}</span>
            </div>
          )}

          {forgotStep === 'request' && (
            <>
              <p className="text-xs text-slate-600">
                Nhập <strong>tên đăng nhập</strong> (VD: <code>nguyenhuythanh</code>) hoặc <strong>mã nhân viên</strong>{' '}
                (VD: <code>SAF-0010</code>). Hệ thống sẽ gửi mã OTP 6 chữ số về Zalo đã liên kết với{' '}
                <strong>Bot Safco Agent</strong>.
              </p>
              <div>
                <label className="label-field">Tên đăng nhập hoặc Mã nhân viên *</label>
                <input
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="nguyenhuythanh hoặc SAF-0010"
                  className="input-field"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowForgot(false)} className="btn-secondary">
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleRequestOtp}
                  disabled={forgotBusy || forgotEmail.trim().length < 2}
                  className="btn-primary"
                >
                  {forgotBusy ? 'Đang gửi OTP...' : 'Gửi mã OTP qua Zalo'}
                </button>
              </div>
            </>
          )}

          {forgotStep === 'verify' && (
            <>
              <div>
                <label className="label-field">Mã OTP 6 chữ số từ Bot Safco Agent *</label>
                <input
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  maxLength={6}
                  className="input-field font-mono text-base tracking-widest"
                />
              </div>
              <div>
                <label className="label-field">Mật khẩu mới (tối thiểu 8 ký tự) *</label>
                <input
                  type="password"
                  value={forgotNewPwd}
                  onChange={(e) => setForgotNewPwd(e.target.value)}
                  placeholder="••••••••"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-field">Xác nhận mật khẩu mới *</label>
                <input
                  type="password"
                  value={forgotConfirmPwd}
                  onChange={(e) => setForgotConfirmPwd(e.target.value)}
                  placeholder="••••••••"
                  className="input-field"
                />
              </div>
              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  onClick={handleRequestOtp}
                  disabled={forgotBusy}
                  className="btn-secondary text-xs"
                >
                  Gửi lại OTP
                </button>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowForgot(false)} className="btn-secondary">
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleVerifyOtp}
                    disabled={forgotBusy || forgotOtp.length !== 6 || forgotNewPwd.length < 8}
                    className="btn-primary"
                  >
                    {forgotBusy ? 'Đang xác nhận...' : 'Đổi mật khẩu'}
                  </button>
                </div>
              </div>
            </>
          )}

          {forgotStep === 'done' && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowForgot(false)} className="btn-primary">
                Quay lại đăng nhập ngay
              </button>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
