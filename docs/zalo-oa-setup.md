# Hướng dẫn cấu hình & kích hoạt Zalo Official Account (OA)

Tài liệu này mô tả đầy đủ bộ thông tin xác thực cần chuẩn bị để chuyển kênh thông báo Zalo OA từ chế độ `MOCK` (phát triển/kiểm thử) sang chế độ `LIVE` (sản xuất) trên hệ thống **SAFCO Giao Việc**.

---

## 1. Biến môi trường bắt buộc (`.env`)

| Biến môi trường | Ý nghĩa | Ghi chú bảo mật |
|---|---|---|
| `ZALO_PROVIDER_MODE` | `MOCK` hoặc `LIVE` | Mặc định `MOCK` ở dev/test |
| `ZALO_APP_ID` | ID ứng dụng trên Zalo Developers | Công khai, dùng cho OAuth & Webhook MAC |
| `ZALO_APP_SECRET` | Secret Key của ứng dụng Zalo | **Tuyệt đối không commit vào Git** |
| `ZALO_OA_ID` | Official Account ID của Công ty SAFCO | Lưu trong bảng `zalo_accounts` |
| `ZALO_WEBHOOK_SECRET` | OA Secret Key dùng xác thực `X-ZEvent-Signature` | Lưu dạng mã hóa AES-256-GCM trong DB |
| `ZALO_REDIRECT_URI` | URL callback sau khi duyệt OAuth | VD: `https://giaoviec.safco.vn/api/v1/zalo/oauth/callback` |
| `ENCRYPTION_KEY` | Khóa 64 ký tự hex mã hóa token trong DB | Dùng riêng cho môi trường production |

---

## 2. Quy trình kết nối chính thức (LIVE)

1. Đăng ký ứng dụng tại [developers.zalo.me](https://developers.zalo.me), liên kết với Zalo OA chính thức của SAFCO.
2. Cấu hình **Webhook URL** trên Zalo Developers trỏ về `POST https://<domain>/api/v1/webhooks/zalo` và bật các sự kiện: `follow`, `unfollow`, `user_send_text`, `user_send_image`, `user_send_file`.
3. Đăng nhập hệ thống SAFCO Giao Việc bằng tài khoản `SUPER_ADMIN` → vào trang **Tích hợp Zalo OA (`/zalo-settings`)**:
   - Nhập `OA ID`, `App ID`, `Webhook Secret`, chọn chế độ `LIVE` và bấm **Lưu cấu hình**.
   - Gọi `GET /api/v1/zalo/oauth/url` và mở link trên trình duyệt Quản trị viên OA để cấp quyền OAuth → hệ thống tự động nhận token và lưu dạng mã hóa AES-256-GCM.
4. Liên kết **Zalo User ID (UID)** của từng nhân viên tại tab **Liên kết Nhân viên**.
5. Khi nhân viên không tương tác OA quá **48 giờ**, hệ thống sẽ kiểm tra chính sách tương tác và ưu tiên gửi qua **ZBS Template** đã được Zalo phê duyệt; nếu chưa có ZBS Template sẽ ghi log `SKIPPED (OUTSIDE_48H_NO_ZBS_TEMPLATE)` và vẫn đảm bảo gửi thông báo In-app bình thường.

---

## 3. Nguyên tắc an toàn vận hành

- Hệ thống **không bao giờ** dùng tool tự động hóa Zalo cá nhân hay API không chính thức.
- Lỗi từ Zalo API (mạng chập chờn, hết hạn token, người dùng bỏ quan tâm) **không bao giờ làm gián đoạn luồng giao việc chính**; toàn bộ trạng thái gửi được lưu vết đầy đủ trong `notification_logs` để tra cứu tại tab **Nhật ký gửi thông báo**.
