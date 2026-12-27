import { CheckCircle2, MessageSquareCode, ShieldAlert } from 'lucide-react';

export function ZaloSettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <MessageSquareCode className="h-5 w-5 text-navy-800" />
          Cấu hình Tích hợp Zalo Official Account (OA)
        </h1>
        <p className="text-sm text-slate-500">
          Kết nối Zalo OA chính thức (OpenAPI + ZBS Template + Webhook) gửi thông báo giao việc & nhắc hạn tự động
        </p>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <div className="font-semibold">Chế độ hiện tại: MOCK (Sẵn sàng cho Lần 6)</div>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              Cơ sở dữ liệu đã khởi tạo bảng <code>zalo_accounts</code>, <code>employee_zalo_accounts</code> và{' '}
              <code>notification_logs</code>. Toàn bộ tính năng OAuth, liên kết Zalo UID nhân viên, Webhook xác thực chữ ký và
              Provider gửi tin sẽ được kích hoạt đầy đủ ở <strong>Lần 6 — Tích hợp Zalo OA</strong>.
            </p>
          </div>
        </div>
      </div>

      <div className="card p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Danh mục biến môi trường cần chuẩn bị khi bật chế độ LIVE</h2>
        <ul className="space-y-2 text-sm text-slate-700">
          {[
            'ZALO_APP_ID — ID ứng dụng Zalo Developers',
            'ZALO_APP_SECRET — Khóa bí mật ứng dụng (mã hóa lưu an toàn)',
            'ZALO_OA_ID — Official Account ID của Công ty SAFCO',
            'ZALO_WEBHOOK_SECRET — Khóa xác thực chữ ký sự kiện Webhook từ Zalo',
            'Mã ZBS Template đã được Zalo duyệt cho thông báo giao việc & nhắc deadline',
          ].map((item) => (
            <li key={item} className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
