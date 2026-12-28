# Hướng dẫn Triển khai SAFCO Giao Việc lên Vercel (Frontend) + Render (Backend)

Tài liệu cấu hình triển khai Production từ GitHub repo `https://github.com/huythanh666/safco_task_management`.

---

## 1. Chuẩn bị Cơ sở dữ liệu MySQL trên Cloud (Miễn phí)

> **Lưu ý quan trọng:** Render chỉ cung cấp PostgreSQL miễn phí, **không có MySQL**. Vì hệ thống sử dụng MySQL 8 + Prisma, bạn cần tạo 1 MySQL Cloud miễn phí (mất ~2 phút):

- **Khuyên dùng 1 — TiDB Cloud Serverless (MySQL 8 tương thích 100%, miễn phí):**
  1. Vào https://tidbcloud.com → **Create Cluster (Serverless, Region: Singapore)** → **Connect** → copy chuỗi `DATABASE_URL` dạng:
     `mysql://<user>:<password>@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/safco_giao_viec?sslaccept=strict`
- **Khuyên dùng 2 — Aiven MySQL Free (MySQL 8 chính chủ, miễn phí):**
  1. Vào https://console.aiven.io → **Create Service → MySQL → Free Plan (Singapore)** → copy Service URI (chuyển `mysql://...` và thêm `?ssl-mode=REQUIRED`).

---

## 2. Deploy Backend Web Service lên Render (`render.yaml` đã cấu hình sẵn)

1. Truy cập https://dashboard.render.com → bấm **New +** → chọn **Blueprint** (hoặc **Web Service**).
2. Kết nối GitHub repo **`huythanh666/safco_task_management`** (nhánh `main`).
   - Nếu chọn **Blueprint**, Render tự đọc toàn bộ cấu hình trong file `render.yaml` (`rootDir: backend`, `region: singapore`, `buildCommand`, `startCommand`, `/health`).
   - Nếu tạo **Web Service** thủ công:
     - **Root Directory:** `backend`
     - **Build Command:** `npm ci --include=dev && npm run build:render`
     - **Start Command:** `npm run start:render`
     - **Health Check Path:** `/health`
3. Điền **4 biến môi trường còn thiếu** trên Render:
   - `DATABASE_URL` = chuỗi kết nối MySQL Cloud ở Bước 1
   - `CORS_ORIGIN` = URL Vercel của bạn (VD: `https://safco-giao-viec.vercel.app,https://*.vercel.app`)
   - `ZALO_BOT_TOKEN` = Token HTTP API của `Bot Safco Agent`
   - `ZALO_BOT_WEBHOOK_SECRET` = chuỗi bí mật bất kỳ từ 8–256 ký tự (VD: `safco-bot-webhook-secret-2026`)
   - *(Khuyên dùng)* Đổi `ENCRYPTION_KEY` sang 64 ký tự hex ngẫu nhiên riêng cho Production.
4. Sau khi Render build & chạy xong (URL dạng `https://safco-giao-viec-api.onrender.com`), kiểm tra `https://safco-giao-viec-api.onrender.com/health` trả về `{"status":"ok"}`.
5. **Nạp dữ liệu 28 nhân sự SAFCO & 4 phòng ban (chạy 1 lần duy nhất):**
   - Trong máy local (tại `D:\projects\safco_giao_viec\backend`), chạy 1 lệnh trỏ tạm `DATABASE_URL` sang MySQL Cloud:
     ```powershell
     $env:DATABASE_URL="mysql://..."
     npx prisma migrate deploy
     npx tsx prisma/seed.ts
     ```
   - *(Hoặc mở Render Shell nếu dùng gói trả phí và chạy `npx tsx prisma/seed.ts`.)*

---

## 3. Deploy Frontend lên Vercel

Dự án đã có sẵn `frontend/vercel.json` (tự động rewrite SPA cho React Router).
1. **Root Directory:** `frontend`
2. **Framework Preset:** `Vite`
3. **Environment Variable bắt buộc:**
   - `VITE_API_BASE_URL` = `https://<ten-service-render-cua-ban>.onrender.com/api/v1`
4. Sau khi gắn `VITE_API_BASE_URL`, bấm **Redeploy** trên Vercel để Vite đóng gói đúng địa chỉ Backend Render.

---

## 4. Cấu hình Zalo Bot Webhook HTTPS & Lưu ý File Lưu trữ trên Cloud

1. **Zalo Bot Webhook (chạy mượt 24/7 trên Production):**
   - Đăng nhập trang Web Vercel bằng tài khoản `admin` / `Safco@2027` → vào **Tích hợp Zalo Bot** → mục **Đăng ký Webhook HTTPS (Production)**:
     - URL: `https://<ten-service-render>.onrender.com/api/v1/webhooks/zalo`
     - Secret: khớp đúng `ZALO_BOT_WEBHOOK_SECRET` đã điền trên Render → bấm **Đăng ký (setWebhook)**.
2. **Lưu ý quan trọng về File đính kèm trên Render Free Tier:**
   - Ổ `G:\My Drive\SAFCO_TASK_MANAGEMENT` chỉ tồn tại trên máy Windows cục bộ của bạn, **không tồn tại trên máy chủ Linux của Render**.
   - Ở chế độ mặc định trên Render Free (`LOCAL_STORAGE_DIR=/tmp/safco_uploads`), tệp tải lên sẽ mất khi Render khởi động lại container.
   - Để lưu file báo cáo **vĩnh viễn thẳng lên Google Drive** khi chạy trên Render Cloud, bước tiếp theo có thể nâng cấp thêm **`GoogleDriveApiStorageProvider`** (dùng Google Drive API v3 OAuth2 Refresh Token) hoặc gắn **Render Persistent Disk / Cloudflare R2**.
