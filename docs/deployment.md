# Hướng dẫn Triển khai Production, Migration & Backup/Restore — SAFCO Giao Việc

Tài liệu này hướng dẫn triển khai hệ thống **SAFCO Giao Việc** lên máy chủ Production bằng **Docker Compose + Nginx**, kèm quy trình chạy migration, sao lưu/phục hồi dữ liệu và cấu hình SSL/Webhook.

---

## 1. Kiến trúc triển khai Production (`docker-compose.prod.yml`)

Hệ thống gồm **6 container** kết nối nội bộ qua mạng Docker:

| Container | Vai trò | Cổng / Lưu trữ |
|---|---|---|
| `safco_prod_nginx` | Reverse proxy (`/api` → backend, `/` → frontend), gzip, upload tối đa `110 MB` | Cổng `80` (đặt sau Cloudflare/TLS hoặc Certbot) |
| `safco_prod_frontend` | Static React SPA (Nginx Alpine) | Nội bộ `:80` |
| `safco_prod_backend` | ExpressJS API + Prisma + Zalo Bot Poller | Nội bộ `:4000`, volume `uploads_prod_data` |
| `safco_prod_worker` | BullMQ Worker xử lý nhắc hạn deadline & retry | Kết nối MySQL & Redis |
| `safco_prod_mysql` | MySQL 8.0 (`utf8mb4_unicode_ci`, UTC) | Volume `mysql_prod_data` |
| `safco_prod_redis` | Redis 7 (Append-Only persistence + mật khẩu) | Volume `redis_prod_data` |

---

## 2. Các bước triển khai từ đầu

### Bước 1: Chuẩn bị file môi trường Production
```bash
cp .env.production.example .env.production
# Điền mật khẩu mạnh cho MySQL, Redis, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, ENCRYPTION_KEY, ZALO_BOT_TOKEN
```

### Bước 2: Build và khởi chạy toàn bộ stack
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```
> Container `backend` tự động chạy `npx prisma migrate deploy` trước khi khởi động server API.

### Bước 3: Seed dữ liệu ban đầu (chỉ chạy 1 lần khi triển khai mới)
```bash
docker exec -it safco_prod_backend npx tsx prisma/seed.ts
```
> Sau khi đăng nhập bằng `admin@safco.vn` (`Safco@2026`), hãy **đổi mật khẩu ngay** và cập nhật tài khoản nhân sự thật của SAFCO.

### Bước 4: Kiểm tra sức khỏe hệ thống
- Truy cập `http://<server-ip>/health` → trả về `{"success":true,"status":"ok"}`.
- Truy cập `http://<server-ip>/api/docs` → tài liệu Swagger API.
- Xem log worker & backend:
  ```bash
  docker compose -f docker-compose.prod.yml logs -f backend worker
  ```

---

## 3. Cấu hình HTTPS & Zalo Bot Webhook (Production)

1. Trỏ tên miền (ví dụ `giaoviec.safco.vn`) về IP máy chủ và bật SSL/TLS (qua Nginx + Let's Encrypt Certbot hoặc Cloudflare Tunnel/Proxy).
2. Cập nhật `CORS_ORIGIN=https://giaoviec.safco.vn` trong `.env.production` và khởi động lại `backend`.
3. Đăng nhập quyền `SUPER_ADMIN` → vào **Tích hợp Zalo Bot (`/zalo-settings`)** → mục **Đăng ký Webhook HTTPS**:
   - URL: `https://giaoviec.safco.vn/api/v1/webhooks/zalo`
   - Secret token: khớp với `ZALO_BOT_WEBHOOK_SECRET` (`8–256` ký tự).
   - Bấm **Đăng ký (`setWebhook`)** (khi đã bật Webhook, poller tự động nhường để tránh xung đột với Zalo Bot).

---

## 4. Quy trình nâng cấp phiên bản & Database Migration

```bash
git pull origin main
docker compose --env-file .env.production -f docker-compose.prod.yml build backend worker frontend
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```
Lệnh `npx prisma migrate deploy` được thực thi tự động khi container `backend` khởi động lại.

---

## 5. Sao lưu & Phục hồi dữ liệu (Backup & Restore)

### Sao lưu MySQL (Windows PowerShell)
```powershell
.\scripts\backup-mysql.ps1 -ContainerName safco_prod_mysql -RootPassword "<MYSQL_ROOT_PASSWORD>"
```
### Sao lưu MySQL (Linux Bash / Cron hàng đêm)
```bash
docker exec safco_prod_mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers safco_giao_viec | gzip > backups/safco_$(date +%F_%H%M).sql.gz
```

### Phục hồi MySQL (Windows PowerShell)
```powershell
.\scripts\restore-mysql.ps1 -BackupFile ".\backups\safco_giao_viec_20261228_020000.sql" -ContainerName safco_prod_mysql -RootPassword "<MYSQL_ROOT_PASSWORD>"
```

### Sao lưu tệp đính kèm (`uploads_prod_data`)
```bash
docker run --rm -v safco_giao_viec_uploads_prod_data:/data -v $(pwd)/backups:/backup alpine tar czf /backup/uploads_$(date +%F).tar.gz -C /data .
```
