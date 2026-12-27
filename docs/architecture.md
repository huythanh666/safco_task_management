# Kiến trúc Hệ thống — SAFCO Giao Việc

**Phiên bản:** 1.0 (Lần 1 — Phase 1)  
**Ngày lập:** 2026-12-27  
**Thư mục mã nguồn:** `D:\projects\safco_giao_viec`

---

## 1. Kết quả khảo sát Repository & Môi trường thực tế

| Hạng mục | Kết quả kiểm chứng thực tế | Ghi chú triển khai |
|---|---|---|
| Đường dẫn mã nguồn | `D:\projects\safco_giao_viec` | Đang trống (`0` file), chưa khởi tạo Git |
| Hệ điều hành | Windows | Cần script chạy tương thích PowerShell/Docker |
| Node.js / npm | Node `v25.6.0`, npm `11.8.0` | Dùng `npm` workspaces / package riêng (`pnpm` chưa cài) |
| Git | `2.52.0` | Sẵn sàng khởi tạo repository |
| Docker | CLI `28.5.1` đã cài, **Docker Engine đang tắt** | Cần bật Docker Desktop ở Lần 2 để chạy MySQL 8 & Redis 7 |
| MySQL / Redis cục bộ | Không cài đặt native trên Windows (không có XAMPP/Laragon) | Khuyến nghị dùng Docker Compose cho MySQL 8.0 & Redis 7 |

---

## 2. Kiến trúc tổng thể (High-Level Architecture)

Hệ thống theo mô hình **Modular Monolith Backend + Dedicated Worker Process + React SPA Frontend**, tối ưu cho quy mô công ty ~400 nhân sự, dễ triển khai bằng Docker Compose và dễ bảo trì.

```mermaid
flowchart TB
    subgraph Clients["Người dùng (Desktop / Tablet / Mobile)"]
        Web["React SPA (Vite + TypeScript + Tailwind)"]
        ZaloApp["Ứng dụng Zalo (Nhân viên)"]
    end

    subgraph Edge["Nginx Reverse Proxy"]
        Nginx["Nginx (TLS, Static SPA, /api -> Backend, /webhooks/zalo)"]
    end

    subgraph AppTier["Application Tier (Node.js + TypeScript)"]
        API["Backend API Server (ExpressJS + Zod + RBAC + Swagger)"]
        Worker["Background Worker Process (BullMQ Consumers)"]
    end

    subgraph DataTier["Data & Storage Tier"]
        MySQL[("MySQL 8.0 (Prisma ORM)")]
        Redis[("Redis 7 (BullMQ Queues + Rate Limit)")]
        Storage["File Storage Abstraction (Local Storage / S3-MinIO)"]
    end

    subgraph External["External Integration"]
        ZaloOA["Zalo Official Account OpenAPI & ZBS"]
    end

    Web --> Nginx
    Nginx --> API
    ZaloOA -- "Webhook (verified signature)" --> Nginx
    API --> MySQL
    API --> Redis
    API --> Storage
    Worker --> Redis
    Worker --> MySQL
    Worker --> ZaloOA
    ZaloOA --> ZaloApp
```

### Nguyên tắc phân tầng bắt buộc (Coding Rules)

1. **Backend 4 lớp rõ ràng trong từng module (`backend/src/modules/<module>/`):**
   - `*.routes.ts`: Khai báo route, gắn middleware (`authenticate`, `authorize`, `validate`, `rateLimit`).
   - `*.controller.ts`: Chỉ nhận HTTP request, gọi service, trả chuẩn HTTP response envelope. **Cấm truy vấn DB trong controller.**
   - `*.service.ts`: Toàn bộ business logic, RBAC theo phạm vi phòng ban/dữ liệu (chống IDOR), giao dịch `prisma.$transaction`, phát sự kiện ghi `task_history`, lập lịch nhắc nhở.
   - `*.repository.ts`: Truy vấn Prisma ORM thuần túy.
   - `*.schema.ts`: Zod schema kiểm tra đầu vào (body, params, query).
2. **Frontend tách biệt logic nghiệp vụ khỏi UI:**
   - `src/api/`: Gọi API qua Axios instance (tự động gắn Bearer token và silent refresh token khi gặp `401`).
   - `src/features/`: TanStack Query hooks (`useQuery`, `useMutation`), Zod form schemas.
   - `src/components/` & `src/pages/`: Chỉ hiển thị và điều phối tương tác, **không nhúng business rule vào React component**.
3. **Abstraction Layers chống phụ thuộc cứng:**
   - `IStorageProvider`: `LocalStorageProvider` (lưu tại `storage/uploads/`, ngoài web root) và `S3StorageProvider` (S3/MinIO cho production).
   - `IZaloNotificationProvider`: `MockZaloProvider` (dev/test, ghi log đầy đủ không giả mạo kết nối thật) và `LiveZaloOAProvider` (Zalo OA OpenAPI + ZBS Template).
   - Lỗi từ Zalo API **tuyệt đối không được chặn luồng giao việc chính**.

---

## 3. Thiết kế Phân quyền (RBAC & Data-Scope Authorization)

Mọi thao tác nhạy cảm đều được kiểm tra 2 lớp tại backend:
- **Lớp 1 — Permission-based RBAC:** Kiểm tra vai trò (`SUPER_ADMIN`, `DIRECTOR`, `DEPARTMENT_LEAD`, `EMPLOYEE`) có mã quyền tương ứng trong `role_permissions`.
- **Lớp 2 — Data-Scope & Anti-IDOR Guard (trong Service):**
  - `SUPER_ADMIN`: Toàn quyền quản trị hệ thống, người dùng, phòng ban, phân quyền, cấu hình hệ thống, Zalo OA.
  - `DIRECTOR`: Xem toàn bộ công việc công ty; giao việc trực tiếp hoặc giao phòng ban; phê duyệt hoàn thành & phê duyệt gia hạn deadline công việc cha; xem báo cáo toàn công ty.
  - `DEPARTMENT_LEAD`: Chỉ xem/quản lý công việc thuộc phòng ban mình làm Trưởng phòng (hoặc công việc gán trực tiếp cho mình); tạo và giao subtask cho nhân viên trong phòng; duyệt nghiệm thu subtask; duyệt gia hạn subtask nếu `<= parent.current_deadline`; cập nhật tiến độ tổng công việc phòng ban và gửi báo cáo lên Giám đốc.
  - `EMPLOYEE`: Chỉ xem công việc/subtask được giao cho mình (hoặc là người phối hợp/được mention trong phạm vi cho phép); không được sửa công việc của nhân viên khác; không thể tự đặt trạng thái `COMPLETED` hoặc `OVERDUE`.

---

## 4. Máy trạng thái Công việc & Quy tắc Nghiệp vụ cốt lõi

### 4.1. Luồng trạng thái Task / Subtask

```mermaid
stateDiagram-v2
    [*] --> NEW
    NEW --> PENDING_ACCEPTANCE: Giao cho người/phòng phụ trách
    PENDING_ACCEPTANCE --> ACCEPTED: Người nhận xác nhận tiếp nhận
    ACCEPTED --> IN_PROGRESS: Bắt đầu thực hiện / cập nhật tiến độ > 0%
    IN_PROGRESS --> WAITING: Tạm chờ phụ thuộc bên ngoài (ghi rõ lý do)
    WAITING --> IN_PROGRESS: Tiếp tục xử lý
    IN_PROGRESS --> SUBMITTED: Nộp kết quả hoàn thành
    SUBMITTED --> COMPLETED: Người duyệt phê duyệt
    SUBMITTED --> REVISION_REQUIRED: Yêu cầu chỉnh sửa / làm lại
    REVISION_REQUIRED --> IN_PROGRESS: Tiếp tục xử lý lại
    REVISION_REQUIRED --> SUBMITTED: Nộp lại kết quả
    NEW --> CANCELLED: Hủy việc (Giám đốc/Người tạo)
    PENDING_ACCEPTANCE --> CANCELLED: Hủy việc
    ACCEPTED --> CANCELLED: Hủy việc
    IN_PROGRESS --> CANCELLED: Hủy việc
    WAITING --> CANCELLED: Hủy việc
    REVISION_REQUIRED --> CANCELLED: Hủy việc
```

### 4.2. Các quy tắc nghiệp vụ bất biến

1. **Quá hạn (Overdue) tính động:** `is_overdue = (now > current_deadline) && status NOT IN ('COMPLETED', 'CANCELLED')`. Không cho phép user set tay trạng thái quá hạn.
2. **Bảo toàn Deadline gốc:** `original_deadline` không bao giờ bị ghi đè sau khi tạo. Mọi thay đổi `current_deadline` đều phải đi qua quy trình phê duyệt (`task_approvals`) và ghi vết vào `task_history`.
3. **Ràng buộc Subtask vs Parent Task:**
   - `subtask.current_deadline <= parent_task.current_deadline` theo mặc định.
   - Nếu gia hạn subtask vượt `parent_task.current_deadline`: hệ thống bắt buộc chuyển cấp (`escalation`) lên Giám đốc để duyệt gia hạn task cha trước (hoặc duyệt ngoại lệ).
   - Hoàn thành 100% subtask **không tự động** chuyển task cha sang `COMPLETED`; task cha vẫn phải qua bước Trưởng phòng nộp và Giám đốc phê duyệt.
4. **Chuẩn hóa Múi giờ & Giờ hành chính:**
   - Lưu trữ toàn bộ timestamp ở **UTC** trong MySQL (`DATETIME(3)`).
   - Hiển thị và tính toán ngày/giờ hành chính theo **`Asia/Ho_Chi_Minh` (`UTC+7`)**.
   - Quy tắc nhắc `2 giờ làm việc sau khi giao nếu chưa xác nhận` sẽ tính theo bảng cấu hình giờ hành chính (`system_settings`) và bảng ngày lễ (`holidays`).
5. **Chống xung đột cập nhật đồng thời (Optimistic Locking):**
   - Bảng `tasks` và `task_subtasks` dùng cột `version` (INT). Mọi lệnh update trạng thái/tiến độ/deadline kiểm tra `version` trong `prisma.$transaction`.
6. **Quản lý file an toàn:**
   - Kiểm tra MIME thực tế bằng magic bytes (`file-type`) chứ không chỉ tin phần mở rộng tên file.
   - Lưu file ngoài thư mục public, đặt tên UUID, cấp quyền tải qua endpoint có xác thực + kiểm tra quyền truy cập task/subtask + ghi log tải file vào `audit_logs`.
7. **Lịch nhắc nhở & Chống gửi trùng:**
   - Mỗi mốc nhắc dùng `dedupe_key` duy nhất (ví dụ: `task:125:BEFORE_24H:2026-12-28T10:00:00Z`).
   - Khi task chuyển sang `COMPLETED` hoặc `CANCELLED`, hoặc khi gia hạn deadline được duyệt: hủy toàn bộ job BullMQ đang `SCHEDULED` cũ và tạo lại lịch mới tương ứng.

---

## 5. Rủi ro kỹ thuật & Biện pháp kiểm soát

| STT | Rủi ro | Tác động | Biện pháp giảm thiểu |
|---|---|---|---|
| 1 | **Docker Engine hiện đang tắt trên máy dev** | Chưa chạy được MySQL 8 & Redis 7 ngay nếu không khởi động Docker | Cung cấp `docker-compose.yml` chuẩn (MySQL 8 + Redis 7) và hướng dẫn khởi động 1 lệnh; chạy unit test không phụ thuộc DB song song với integration test có DB. |
| 2 | **Chính sách nhắn tin Zalo OA (cửa sổ tương tác 48 giờ & template ZBS)** | Tin nhắn tự do đến UID không tương tác gần đây sẽ bị Zalo từ chối | Lưu `last_user_interaction_at` & `is_following_oa` trong `employee_zalo_accounts`; ưu tiên ZBS template được duyệt khi quá hạn cửa sổ tương tác; fallback sang In-app Notification + ghi `notification_logs` chi tiết. |
| 3 | **Gửi trùng hoặc sót nhắc deadline khi worker khởi động lại / gia hạn deadline** | Gây spam nhân viên hoặc quên nhắc | Dùng `dedupe_key` UNIQUE trong `task_reminders`, lưu `bullmq_job_id` để remove/reschedule an toàn, cộng thêm cron quét phục hồi (reconciliation sweep) mỗi 5 phút. |
| 4 | **Quét mã độc file upload trên môi trường chưa có ClamAV** | Nguy cơ tải lên file giả mạo định dạng | Bắt buộc kiểm tra magic-bytes MIME, giới hạn dung lượng, chặn file thực thi (`.exe`, `.bat`, `.sh`, `.js`, `.html`), lưu ngoài web root, thiết kế sẵn hook `IMalwareScanner` hỗ trợ bật ClamAV bằng biến môi trường. |
| 5 | **Rò rỉ dữ liệu chéo phòng ban (IDOR)** | Nhân viên phòng A xem/tải file của phòng B | Mọi endpoint task, subtask, file, comment đều kiểm tra quyền sở hữu/phòng ban tập trung qua `TaskAccessPolicy` ở tầng Service và viết integration test riêng cho IDOR. |
| 6 | **Sai lệch số liệu hiệu suất do phụ thuộc bên ngoài** | Đánh giá bất công nhân viên khi việc đang `WAITING` | Ghi nhận khoảng thời gian ở trạng thái `WAITING` trong `task_history` để báo cáo tách bạch thời gian thực làm và thời gian chờ phụ thuộc. |

---

## 6. Những điểm nghiệp vụ cần làm rõ trước Lần 2

Các điểm dưới đây có ảnh hưởng trực tiếp tới cấu hình mặc định trong database seed và logic xử lý. Đề xuất mặc định được ghi rõ để người dùng dễ xác nhận nhanh:

1. **Giờ hành chính & ngày làm việc mặc định của SAFCO:**
   - *Đề xuất mặc định:* Thứ 2 – Thứ 7, sáng `08:00–12:00`, chiều `13:00–17:00` (nghỉ Chủ nhật) — hay Thứ 2 – Thứ 6?
2. **Định dạng mã công việc (`task_code`) và giới hạn dung lượng file:**
   - *Đề xuất mặc định:* Mã task dạng `TASK-000001` (subtask dạng `TASK-000001-S01`), giới hạn dung lượng `25 MB` cho tài liệu/ảnh và `100 MB` cho video/nén.
3. **Trường hợp nhân viên thuộc nhiều phòng ban:**
   - *Đề xuất mặc định:* 1 nhân viên có 1 phòng ban chính (`is_primary = true`) và có thể thuộc thêm phòng ban kiêm nhiệm; Trưởng phòng chỉ giao subtask cho nhân viên thuộc phòng ban của mình.
4. **Thông tin Zalo OA:**
   - *Đề xuất mặc định:* Trong quá trình phát triển sẽ bật `ZALO_PROVIDER_MODE=MOCK` (ghi log & mô phỏng đầy đủ trong UI), sẵn sàng chuyển sang `LIVE` ngay khi SAFCO cung cấp `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_ID`, `ZALO_WEBHOOK_SECRET` và mã ZBS Template đã duyệt.
