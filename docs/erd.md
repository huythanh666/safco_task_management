# Thiết kế Cơ sở dữ liệu & ERD — SAFCO Giao Việc

**Hệ quản trị CSDL:** MySQL 8.0 (`utf8mb4_unicode_ci`)  
**ORM:** Prisma ORM  
**Tổng số bảng:** **23 bảng** chuẩn hóa (bao gồm đủ **18 bảng bắt buộc** theo đặc tả mục 14 + **5 bảng vận hành thiết yếu**: `user_roles`, `refresh_tokens`, `system_settings`, `holidays`, `audit_logs`).  
**File Prisma Schema đầy đủ:** [database-schema.prisma](database-schema.prisma)

---

## 1. Sơ đồ quan hệ thực thể (ERD)

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned_to
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : belongs_to
    users ||--o{ refresh_tokens : owns

    departments ||--o{ departments : parent_of
    users ||--o{ departments : leads
    departments ||--o{ department_members : contains
    users ||--o{ department_members : member_of

    users ||--o{ tasks : creates
    users ||--o{ tasks : main_responsible
    departments ||--o{ tasks : assigned_dept

    tasks ||--o{ task_assignees : assigns
    users ||--o{ task_assignees : receives

    tasks ||--o{ task_subtasks : contains
    users ||--o{ task_subtasks : assigned_subtask
    users ||--o{ task_subtasks : reviews_subtask

    tasks ||--o{ task_files : attaches
    task_subtasks ||--o{ task_files : attaches_subtask
    task_comments ||--o{ task_files : attaches_comment
    users ||--o{ task_files : uploads

    tasks ||--o{ task_comments : discusses
    task_subtasks ||--o{ task_comments : discusses_subtask
    task_comments ||--o{ task_comments : replies_to
    users ||--o{ task_comments : writes

    tasks ||--o{ task_history : logs
    task_subtasks ||--o{ task_history : logs_subtask
    users ||--o{ task_history : acts

    tasks ||--o{ task_approvals : requests
    task_subtasks ||--o{ task_approvals : requests_subtask
    task_approvals ||--o{ task_approvals : escalates_to
    users ||--o{ task_approvals : submits_approval
    users ||--o{ task_approvals : reviews_approval

    tasks ||--o{ task_notifications : triggers
    task_subtasks ||--o{ task_notifications : triggers_subtask
    users ||--o{ task_notifications : receives_notif

    tasks ||--o{ task_reminders : schedules
    task_subtasks ||--o{ task_reminders : schedules_subtask
    users ||--o{ task_reminders : reminds

    task_reminders ||--o{ notification_logs : delivery_of
    task_notifications ||--o{ notification_logs : channel_log_of
    users ||--o{ notification_logs : sent_to

    zalo_accounts ||--o{ employee_zalo_accounts : links
    users ||--o| employee_zalo_accounts : linked_zalo

    users ||--o{ system_settings : updates
    users ||--o{ holidays : configures
    users ||--o{ audit_logs : audited_actor
```

---

## 2. Giải thích chi tiết từng bảng (23 bảng)

### Nhóm A — Người dùng, Tổ chức & Phân quyền (7 bảng)

| # | Tên bảng | Mục đích | Các cột chính |
|---|---|---|---|
| 1 | `users` | Tài khoản nhân viên, quản lý (`S`), quản đốc (`SS`), tổng giám đốc (`SSS`), admin | `id`, `employee_code` (UNIQUE), `full_name`, `job_title`, `hierarchy_level` (`SSS`/`SS`/`S`/`STAFF`), `email` (UNIQUE), `phone`, `password_hash`, `avatar_url`, `status`, `last_login_at`, `deleted_at`, `created_at`, `updated_at` |
| 2 | `roles` | Vai trò hệ thống (`SUPER_ADMIN`, `DIRECTOR`, `DEPARTMENT_LEAD`, `EMPLOYEE`) | `id`, `code` (UNIQUE), `name`, `description`, `created_at`, `updated_at` |
| 3 | `permissions` | Danh mục quyền chi tiết dạng `<module>:<action>` | `id`, `code` (UNIQUE), `module`, `description`, `created_at` |
| 4 | `role_permissions` | Liên kết N-N giữa Vai trò và Quyền | `role_id`, `permission_id` (PK kép) |
| 5 | `user_roles` | Gán vai trò cho người dùng (chuẩn hóa M-N, hỗ trợ mở rộng) | `user_id`, `role_id`, `assigned_at` (PK kép) |
| 6 | `refresh_tokens` | Lưu hash refresh token, hỗ trợ token rotation & thu hồi khi phát hiện tái sử dụng | `id`, `user_id`, `token_hash` (UNIQUE), `family_id`, `expires_at`, `revoked_at`, `replaced_by_id`, `ip_address`, `user_agent`, `created_at` |
| 7 | `departments` | Danh mục phòng ban, hỗ trợ cấu trúc cha-con và gắn Trưởng phòng | `id`, `code` (UNIQUE), `name`, `description`, `parent_department_id`, `lead_user_id`, `is_active`, `deleted_at`, `created_at`, `updated_at` |
| 8 | `department_members` | Thành viên thuộc phòng ban (1 nhân viên có thể thuộc nhiều phòng ban) | `id`, `department_id`, `user_id`, `is_primary`, `joined_at`, `created_at`, `updated_at` |

### Nhóm B — Quản lý Công việc, Subtask, File, Trao đổi & Phê duyệt (7 bảng)

| # | Tên bảng | Mục đích | Các cột chính |
|---|---|---|---|
| 9 | `tasks` | Bảng trung tâm lưu công việc cấp trực tiếp hoặc cấp phòng ban | `id`, `task_code` (UNIQUE), `title`, `description`, `assignment_type`, `created_by`, `assigned_department_id`, `main_assignee_id`, `priority`, `start_date`, `original_deadline`, `current_deadline`, `status`, `progress_percent`, `submission_note`, `version`, `accepted_at`, `submitted_at`, `completed_at`, `cancelled_at`, `deleted_at`, `created_at`, `updated_at` |
| 10 | `task_assignees` | Danh sách người thực hiện / phối hợp / duyệt gắn với task (chống giao trùng) | `id`, `task_id`, `user_id`, `assignee_role`, `assigned_by`, `accepted_at`, `created_at` |
| 11 | `task_subtasks` | Công việc con do cấp quản lý (`S`/`SS`/`SSS`) chia nhỏ từ task phòng ban | `id`, `parent_task_id`, `subtask_code` (UNIQUE), `title`, `description`, `assigned_to`, `assigned_by`, `reviewer_id`, `priority`, `start_date`, `original_deadline`, `current_deadline`, `status`, `progress_percent`, `submission_note`, `review_comment`, `is_borrowed`, `borrowed_from_dept_id`, `version`, `accepted_at`, `submitted_at`, `completed_at`, `deleted_at`, `created_at`, `updated_at` |
| 12 | `task_files` | Metadata toàn bộ tệp đính kèm (không lưu binary trong MySQL) | `id`, `task_id`, `subtask_id`, `comment_id`, `uploaded_by`, `file_name`, `stored_name`, `storage_provider`, `storage_path`, `file_url`, `file_size`, `mime_type`, `sha256_hash`, `scan_status`, `file_category`, `deleted_at`, `created_at` |
| 13 | `task_comments` | Bình luận, phản hồi theo chuỗi (threaded) và `@mention` | `id`, `task_id`, `subtask_id`, `parent_comment_id`, `author_id`, `content`, `mentioned_user_ids`, `is_edited`, `deleted_at`, `created_at`, `updated_at` |
| 14 | `task_history` | Nhật ký bất biến mọi thay đổi của task & subtask (deadline, tiến độ, trạng thái, file, duyệt) | `id`, `task_id`, `subtask_id`, `actor_id`, `action_type`, `field_name`, `old_value`, `new_value`, `note`, `created_at` |
| 15 | `task_approvals` | Quản lý phê duyệt hoàn thành & yêu cầu gia hạn deadline (kèm luồng escalate) | `id`, `task_id`, `subtask_id`, `approval_type`, `requested_by`, `reviewer_id`, `status`, `previous_deadline`, `requested_deadline`, `reason`, `reviewer_comment`, `escalated_parent_approval_id`, `decided_at`, `created_at`, `updated_at` |

### Nhóm C — Thông báo, Nhắc việc tự động & Tích hợp Zalo OA (5 bảng)

| # | Tên bảng | Mục đích | Các cột chính |
|---|---|---|---|
| 16 | `task_notifications` | Thông báo trong ứng dụng (In-app Notification Center) | `id`, `user_id`, `task_id`, `subtask_id`, `type`, `title`, `body`, `link_url`, `is_read`, `read_at`, `created_at` |
| 17 | `task_reminders` | Lịch nhắc deadline tự động gắn với BullMQ job & khóa chống gửi trùng | `id`, `task_id`, `subtask_id`, `target_user_id`, `reminder_type`, `scheduled_at`, `bullmq_job_id`, `dedupe_key` (UNIQUE), `status`, `sent_at`, `cancelled_at`, `retry_count`, `last_error`, `created_at`, `updated_at` |
| 18 | `notification_logs` | Nhật ký gửi thông báo đa kênh (In-app, Zalo OA, ZBS) & trạng thái delivery | `id`, `reminder_id`, `notification_id`, `channel`, `recipient_user_id`, `recipient_zalo_uid`, `provider_name`, `template_id`, `payload_json`, `status`, `external_message_id`, `error_code`, `error_message`, `attempt_count`, `sent_at`, `created_at`, `updated_at` |
| 19 | `zalo_accounts` | Cấu hình tài khoản Zalo OA công ty (mã hóa token bằng AES-256-GCM) | `id`, `oa_id` (UNIQUE), `oa_name`, `app_id`, `encrypted_access_token`, `encrypted_refresh_token`, `token_expires_at`, `encrypted_webhook_secret`, `provider_mode`, `is_active`, `last_synced_at`, `created_at`, `updated_at` |
| 20 | `employee_zalo_accounts` | Liên kết nhân viên với Zalo UID & theo dõi điều kiện tương tác OA | `id`, `user_id` (UNIQUE), `zalo_account_id`, `zalo_user_id`, `zalo_display_name`, `is_following_oa`, `last_user_interaction_at`, `linked_at`, `verified_at`, `created_at`, `updated_at` |

### Nhóm D — Cấu hình hệ thống & Kiểm toán bảo mật (3 bảng)

| # | Tên bảng | Mục đích | Các cột chính |
|---|---|---|---|
| 21 | `system_settings` | Cấu hình động: lịch nhắc mặc định, giờ hành chính, giới hạn file | `id`, `setting_key` (UNIQUE), `setting_value`, `category`, `description`, `updated_by`, `updated_at` |
| 22 | `holidays` | Danh sách ngày nghỉ lễ để tính giờ làm việc chuẩn (`2 working hours`) | `id`, `holiday_date` (UNIQUE), `name`, `is_recurring`, `created_by`, `created_at` |
| 23 | `audit_logs` | Nhật ký bảo mật toàn hệ thống (đăng nhập, đổi quyền, tải file, cấu hình OA) | `id`, `actor_id`, `action`, `resource_type`, `resource_id`, `ip_address`, `user_agent`, `request_id`, `metadata_json`, `created_at` |

---

## 3. Các mối quan hệ chính (Key Relationships)

1. **Nhân viên ↔ Phòng ban (N-N qua `department_members`):** 1 nhân viên có thể thuộc nhiều phòng ban; mỗi phòng ban có 1 `lead_user_id` (FK → `users`).
2. **Công việc cha → Công việc con (1-N qua `task_subtasks.parent_task_id`):** Khi `tasks.assignment_type = 'DEPARTMENT'`, `assigned_department_id` bắt buộc có giá trị và `main_assignee_id` là Trưởng phòng đó; Trưởng phòng tách thành nhiều `task_subtasks`.
3. **Chống giao trùng (UNIQUE `(task_id, user_id)` trên `task_assignees`):** Không cho phép gán trùng cùng một nhân viên vào cùng một task.
4. **File đa ngữ cảnh (`task_files`):** Mọi file đều thuộc về 1 `task_id` (NOT NULL) và tùy chọn gắn thêm `subtask_id` hoặc `comment_id`, kèm `file_category` (`ASSIGNMENT`, `INSTRUCTION`, `PROGRESS`, `RESULT`, `REVIEW`).
5. **Leo thang gia hạn Subtask (`task_approvals.escalated_parent_approval_id`):** Nếu yêu cầu gia hạn subtask vượt quá `parent_task.current_deadline`, hệ thống tự sinh 1 bản ghi phê duyệt gia hạn cho task cha và liên kết qua tự tham chiếu này.
6. **Liên kết Zalo 1-1 (`employee_zalo_accounts`):** Mỗi nhân viên liên kết tối đa 1 Zalo UID trên 1 OA (`UNIQUE (zalo_account_id, zalo_user_id)` và `UNIQUE (user_id)`).

---

## 4. Các chỉ mục quan trọng (Important Indexes)

| Bảng | Index | Lý do tối ưu |
|---|---|---|
| `tasks` | `(status, current_deadline)` | Quét nhanh Dashboard Deadline: sắp đến hạn 24h/3 ngày, quá hạn, hôm nay |
| `tasks` | `(assigned_department_id, status, deleted_at)` | Lọc danh sách công việc theo phòng ban cho Trưởng phòng & Báo cáo |
| `tasks` | `(main_assignee_id, status, deleted_at)` | Lọc "Việc của tôi" cho Nhân viên |
| `tasks` | `(created_by, created_at)` | Danh sách việc Giám đốc đã giao |
| `task_subtasks` | `(parent_task_id, status, deleted_at)` | Tính tiến độ tổng hợp và hiển thị danh sách subtask trong Task Detail |
| `task_subtasks` | `(assigned_to, status, current_deadline)` | Dashboard cá nhân & phát hiện nhân viên có subtask quá hạn |
| `task_reminders` | `UNIQUE (dedupe_key)` | Đảm bảo tuyệt đối không lập lịch/gửi trùng thông báo |
| `task_reminders` | `(status, scheduled_at)` | Worker reconciliation sweep tìm job sắp đến giờ chạy hoặc bị trễ |
| `task_notifications` | `(user_id, is_read, created_at DESC)` | Tải nhanh Notification Center và đếm số chưa đọc (badge) |
| `task_approvals` | `(reviewer_id, status, created_at DESC)` | Hộp thư chờ duyệt của Giám đốc & Trưởng phòng |
| `task_files` | `(task_id, subtask_id, deleted_at)` | Tải danh sách tệp đính kèm theo task/subtask |
| `task_history` | `(task_id, created_at DESC)` | Hiển thị dòng thời gian lịch sử hoạt động |
| `notification_logs` | `(status, channel, created_at DESC)` | Tra cứu tỷ lệ gửi thành công/thất bại Zalo OA & retry |
| `audit_logs` | `(resource_type, resource_id, created_at DESC)` & `(actor_id, created_at DESC)` | Tra cứu trang Audit Logs & đối soát tải file |

---

## 5. Ràng buộc nghiệp vụ (Business Constraints)

1. **Toàn vẹn giao việc phòng ban:** Nếu `assignment_type = 'DEPARTMENT'` thì `assigned_department_id IS NOT NULL` và phòng ban đó phải đang hoạt động và có `lead_user_id`.
2. **Không tự đặt trạng thái `OVERDUE`:** Enum `TaskStatus` không chứa `OVERDUE`; trạng thái quá hạn luôn được tính từ `current_deadline < UTC_NOW()` khi `status NOT IN (COMPLETED, CANCELLED)`.
3. **Bất biến `original_deadline`:** Sau khi tạo task/subtask, tầng Service không bao giờ cập nhật cột `original_deadline`; chỉ cập nhật `current_deadline` khi có `task_approvals.status = 'APPROVED'`.
4. **Giới hạn phần trăm tiến độ:** `0 <= progress_percent <= 100`.
5. **Khóa kiểm soát cập nhật đồng thời:** Mọi thao tác mutate quan trọng trên `tasks` và `task_subtasks` phải đối chiếu `version` hiện tại và tăng `version = version + 1` trong transaction.
6. **Xóa mềm (Soft Delete):** `users`, `departments`, `tasks`, `task_subtasks`, `task_files`, `task_comments` dùng `deleted_at` để không làm mất dấu vết lịch sử kiểm toán (`task_history`, `audit_logs`).
7. **Bảo mật thông tin nhạy cảm:** `zalo_accounts` chỉ lưu token đã mã hóa AES-256-GCM bằng `ENCRYPTION_KEY` từ biến môi trường; `refresh_tokens` chỉ lưu SHA-256 hash.
