# Hướng dẫn Tích hợp Zalo Bot Platform (Không cần Zalo OA)

Hệ thống **SAFCO Giao Việc** sử dụng trực tiếp **Zalo Bot Platform HTTP API** (`https://bot-api.zaloplatforms.com/bot<BOT_TOKEN>/<method>`) với tài khoản bot **Bot Safco Agent** (`@bot.wUeLkIyj`) — không yêu cầu đăng ký Zalo Official Account (OA) hay mua ZBS Template.

---

## 1. Thông tin Bot hiện tại

- **Tên hiển thị:** `Bot Safco Agent`
- **Bot ID:** `2654916797201548653`
- **Account handle:** `bot.wUeLkIyj`
- **Link mời vào nhóm / mở chat:** https://bot.zaloplatforms.com/groups/invite/bot.wUeLkIyj
- **Bảo mật Token:** `ZALO_BOT_TOKEN` **chỉ được lưu trong `backend/.env` (đã gitignore)** và lưu mã hóa **AES-256-GCM** trong bảng `zalo_accounts` — tuyệt đối không commit vào mã nguồn Git.

---

## 2. Biến môi trường cấu hình (`backend/.env`)

| Biến môi trường | Giá trị mẫu | Mô tả |
|---|---|---|
| `ZALO_PROVIDER_MODE` | `LIVE` hoặc `MOCK` | `LIVE` gửi thật qua `bot-api.zaloplatforms.com`; `MOCK` dùng cho kiểm thử |
| `ZALO_BOT_TOKEN` | `<bot_id>:<secret>` | Token lấy từ Zalo Bot Creator (`https://zalo.me/s/botcreator/`) |
| `ZALO_BOT_WEBHOOK_SECRET` | Chuỗi 8–256 ký tự | Xác thực header `X-Bot-Api-Secret-Token` khi nhận Webhook |
| `ZALO_BOT_INVITE_URL` | `https://bot.zaloplatforms.com/groups/invite/bot.wUeLkIyj` | Đường dẫn mời Bot vào nhóm / hướng dẫn nhân viên |

---

## 3. Cách liên kết nhân viên nhận thông báo tự động

### Cách 1 — Nhân viên tự liên kết (Khuyến nghị cho 400 nhân sự)
1. Nhân viên mở chat với **Bot Safco Agent** (hoặc thêm Bot vào nhóm công việc qua link mời).
2. Nhắn lệnh: `/link <Mã nhân viên>` (VD: `/link SAF-0005`) hoặc `/link <Email công ty>` (VD: `/link nhanvien1@safco.vn`).
3. Hệ thống nhận sự kiện qua **Webhook** (production HTTPS) hoặc nút **Đồng bộ (`getUpdates`)** (local dev), tự lưu `chat_id` vào bảng `employee_zalo_accounts` và nhắn xác nhận ngay trên Zalo.
4. Nhắn `/id` để Bot trả về `chat_id` của cá nhân hoặc của nhóm chat.

### Cách 2 — Quản trị viên gán thủ công
- Đăng nhập tài khoản `SUPER_ADMIN` → vào **Tích hợp Zalo Bot (`/zalo-settings`)** → tab **Liên kết Nhân viên** → nhập `chat_id` cho từng nhân sự.

---

## 4. Triển khai Webhook trên Production

- Zalo Bot API yêu cầu URL Webhook phải là **HTTPS công khai** (không dùng `localhost`).
- Lưu ý: `getUpdates` (polling) và `setWebhook` hoạt động loại trừ lẫn nhau.
- Khi đã có domain HTTPS (VD `https://giaoviec.safco.vn`), vào `/zalo-settings` → mục **Đăng ký Webhook HTTPS** → nhập `https://giaoviec.safco.vn/api/v1/webhooks/zalo` và Secret Token → bấm **Đăng ký (`setWebhook`)**.
