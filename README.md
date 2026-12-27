# SAFCO Giao Việc — Enterprise Task Management System

Hệ thống Quản lý Giao việc Doanh nghiệp cho Công ty SAFCO: giao việc trực tiếp cho nhân viên hoặc giao cấp phòng ban (Trưởng phòng chia việc nhỏ), quản lý deadline & tự động nhắc nhở qua BullMQ/Redis, quản lý tài liệu xuyên suốt vòng đời công việc, phê duyệt hoàn thành & gia hạn deadline, báo cáo quản trị và tích hợp Zalo Official Account (OA).

## Trạng thái dự án

- **Giai đoạn hiện tại:** **Hoàn tất cả 7/7 Lần triển khai** (Kiến trúc & ERD, Database & Core Backend, Frontend 18 trang, Quản lý File bảo mật, Tự động nhắc Deadline Redis/BullMQ, Zalo Bot Platform, và Kiểm thử toàn diện & Đóng gói Production Docker/Nginx)
- **Thư mục mã nguồn:** `D:\projects\safco_giao_viec`
- **Repository GitHub:** https://github.com/huythanh666/safco_task_management.git

## Tài liệu chi tiết

1. [Kiến trúc hệ thống & Quy tắc nghiệp vụ](docs/architecture.md)
2. [Thiết kế Cơ sở dữ liệu & ERD (23 bảng)](docs/erd.md)
3. [Bản thiết kế Prisma Schema (MySQL)](docs/database-schema.prisma)
4. [Thiết kế RESTful API (14 phân hệ)](docs/api-plan.md)
5. [Lộ trình phát triển 7 bước](docs/roadmap.md)
6. [Hướng dẫn tích hợp Zalo Bot Platform](docs/zalo-oa-setup.md)
7. [Hướng dẫn triển khai Production, Migration & Backup/Restore](docs/deployment.md)

## Hướng dẫn chạy Frontend & Backend (Lần 3)

```powershell
# Terminal 1 — Backend API (http://localhost:4000)
docker compose up -d
cd D:\projects\safco_giao_viec\backend
npm run dev

# Terminal 2 — Frontend React SPA (http://localhost:5173)
cd D:\projects\safco_giao_viec\frontend
npm run dev
```

## Hướng dẫn chạy Backend (Lần 2)

```powershell
# 1. Khởi động MySQL 8 & Redis 7
docker compose up -d

# 2. Cài đặt dependencies, chạy migration và seed dữ liệu mẫu
cd backend
npm install
npx prisma migrate deploy
npm run prisma:seed

# 3. Chạy server phát triển (http://localhost:4000, Swagger: http://localhost:4000/api/docs)
npm run dev

# 4. Chạy kiểm thử tự động
npm test
```

### Tài khoản mẫu sau khi seed (mật khẩu chung: `Safco@2026`)

| Vai trò | Email | Phòng ban |
|---|---|---|
| `SUPER_ADMIN` | `admin@safco.vn` | Phòng CNTT |
| `DIRECTOR` | `giamdoc@safco.vn` | Ban Giám Đốc |
| `DEPARTMENT_LEAD` | `truongphong.it@safco.vn` | Trưởng phòng CNTT |
| `DEPARTMENT_LEAD` | `truongphong.cungung@safco.vn` | Trưởng phòng Cung ứng |
| `EMPLOYEE` | `nhanvien1@safco.vn` | Phòng CNTT |
| `EMPLOYEE` | `nhanvien2@safco.vn` | Phòng CNTT |
| `EMPLOYEE` | `nhanvien.cungung@safco.vn` | Phòng Cung ứng |

## Kiến trúc công nghệ (Tech Stack)

| Tầng | Công nghệ |
|---|---|
| Frontend | React 18+, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS, Recharts, React Hook Form, Zod, Axios |
| Backend | Node.js (TypeScript), ExpressJS, Prisma ORM, MySQL 8, JWT (Access + Refresh Rotation), bcrypt, Zod, Swagger/OpenAPI |
| Background Jobs | Redis 7 + BullMQ (Scheduler nhắc deadline, retry an toàn, chống gửi trùng) |
| File Storage | Abstraction layer hỗ trợ Local Storage (ngoài web root, dev) và S3-compatible / MinIO (production) |
| Notification | In-app Notification Center + Zalo OA OpenAPI (có `MockZaloProvider` cho dev/test) |
| Deployment | Docker, Docker Compose, Nginx reverse proxy |

## Tài liệu Lần 1 (Phase 1 Deliverables)

1. [Kiến trúc hệ thống & Quy tắc nghiệp vụ](docs/architecture.md)
2. [Thiết kế Cơ sở dữ liệu & ERD (23 bảng)](docs/erd.md)
3. [Bản thiết kế Prisma Schema (MySQL)](docs/database-schema.prisma)
4. [Thiết kế RESTful API (14 phân hệ)](docs/api-plan.md)
5. [Lộ trình phát triển 7 bước](docs/roadmap.md)

## Cấu trúc thư mục dự kiến

```text
safco_giao_viec/
├── docs/                        # Tài liệu kiến trúc, ERD, API plan, roadmap, hướng dẫn triển khai
├── backend/                     # ExpressJS + TypeScript + Prisma + BullMQ Workers
│   ├── prisma/                  # schema.prisma, migrations, seed.ts
│   ├── src/
│   │   ├── config/              # env validation (Zod), database, redis, swagger, storage
│   │   ├── middlewares/         # auth, rbac, errorHandler, rateLimiter, upload, audit
│   │   ├── modules/             # 14 modules: routes -> controllers -> services -> repositories
│   │   ├── jobs/                # BullMQ queues, deadline scheduler, reminder workers
│   │   ├── providers/           # StorageProvider (Local/S3), ZaloProvider (Live/Mock)
│   │   ├── utils/               # timezone (Asia/Ho_Chi_Minh), working-hours, crypto, logger
│   │   ├── app.ts
│   │   ├── server.ts
│   │   └── worker.ts
│   └── tests/                   # unit & integration tests (Vitest / Supertest)
├── frontend/                    # React + Vite + TypeScript + Tailwind CSS
│   └── src/
│       ├── api/                 # Axios client, interceptors (refresh token), API modules
│       ├── components/          # UI primitives, layout, task/file/notification components
│       ├── features/            # Domain hooks & forms theo từng phân hệ
│       ├── pages/               # 18 trang chuẩn theo đặc tả
│       ├── routes/              # ProtectedRoute, RoleGuard
│       ├── store/               # Auth context / UI state
│       └── utils/               # Date formatting (VN), status/priority badges
├── storage/                     # Thư mục lưu file cục bộ (ngoài web root, bị ignore bởi git)
├── nginx/                       # Cấu hình reverse proxy production
├── docker-compose.yml           # MySQL 8, Redis 7, Backend, Worker, Frontend, Nginx
└── .env.example
```
