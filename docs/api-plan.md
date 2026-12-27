# Kế hoạch Thiết kế RESTful API — SAFCO Giao Việc

**Base URL:** `/api/v1`  
**Tài liệu tương tác:** `/api/docs` (Swagger / OpenAPI 3.0)  
**Xác thực:** `Authorization: Bearer <accessToken>` + `HttpOnly` Refresh Token rotation.

---

## 1. Cấu trúc Response & Error chuẩn

### Thành công (đơn lẻ)
```json
{
  "success": true,
  "data": { "...": "..." },
  "meta": { "requestId": "req_01J..." }
}
```

### Thành công (danh sách có phân trang)
```json
{
  "success": true,
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 145,
    "totalPages": 8
  }
}
```

### Lỗi tập trung
```json
{
  "success": false,
  "error": {
    "code": "DEADLINE_EXCEEDS_PARENT",
    "message": "Hạn hoàn thành công việc con không được vượt quá hạn của công việc cha.",
    "details": []
  }
}
```

---

## 2. Danh sách 14 Phân hệ API

### 2.1. Auth (`/api/v1/auth`)
- `POST /auth/login` — Đăng nhập (có rate limit), trả access token + refresh token.
- `POST /auth/refresh` — Xoay vòng refresh token (phát hiện token reuse sẽ thu hồi cả family).
- `POST /auth/logout` — Thu hồi refresh token hiện tại.
- `GET /auth/me` — Lấy thông tin user, roles, permissions và phòng ban hiện tại.
- `PATCH /auth/change-password` — Đổi mật khẩu (xác thực mật khẩu cũ).

### 2.2. Users (`/api/v1/users`)
- `GET /users` — Danh sách nhân sự (lọc theo phòng ban, role, status, tìm kiếm; phân trang).
- `POST /users` — Tạo tài khoản nhân viên (`SUPER_ADMIN`).
- `GET /users/:id` — Chi tiết nhân viên.
- `PATCH /users/:id` — Cập nhật thông tin, phòng ban, trạng thái (`SUPER_ADMIN`).
- `DELETE /users/:id` — Soft delete tài khoản (`SUPER_ADMIN`).
- `PATCH /users/me/profile` — Cập nhật hồ sơ cá nhân.

### 2.3. Departments (`/api/v1/departments`)
- `GET /departments` — Danh sách phòng ban kèm Trưởng phòng và số thành viên.
- `POST /departments` — Tạo phòng ban (`SUPER_ADMIN`).
- `GET /departments/:id` — Chi tiết phòng ban & danh sách thành viên.
- `PATCH /departments/:id` — Cập nhật phòng ban / đổi Trưởng phòng (`SUPER_ADMIN`).
- `POST /departments/:id/members` — Thêm thành viên vào phòng ban.
- `DELETE /departments/:id/members/:userId` — Gỡ thành viên khỏi phòng ban.

### 2.4. Roles & Permissions (`/api/v1/roles`, `/api/v1/permissions`)
- `GET /roles` — Danh sách 4 vai trò kèm bộ quyền.
- `GET /permissions` — Danh sách toàn bộ quyền theo module.
- `PUT /roles/:id/permissions` — Cập nhật ma trận quyền cho vai trò (`SUPER_ADMIN`).
- `PUT /users/:id/roles` — Gán vai trò cho người dùng (`SUPER_ADMIN`).

### 2.5. Tasks (`/api/v1/tasks`)
- `GET /tasks` — Danh sách công việc theo phạm vi quyền (lọc: `status`, `priority`, `assignmentType`, `departmentId`, `assigneeId`, `deadlineState` [`DUE_TODAY`, `DUE_24H`, `DUE_3D`, `OVERDUE`, `AT_RISK`], `fromDate`, `toDate`, `search`, `sortBy`, `sortOrder`).
- `POST /tasks` — Giao việc mới (`DIRECT` hoặc `DEPARTMENT`, `DIRECTOR`/`SUPER_ADMIN`).
- `GET /tasks/:id` — Chi tiết công việc (kèm subtasks, files, approval history, timeline, cờ `isOverdue` tính động).
- `PATCH /tasks/:id` — Cập nhật thông tin chung (có kiểm tra `version` chống ghi đè).
- `POST /tasks/:id/accept` — Xác nhận tiếp nhận công việc.
- `PATCH /tasks/:id/progress` — Cập nhật tiến độ (`0–100%`) và trạng thái (`IN_PROGRESS` / `WAITING`).
- `POST /tasks/:id/submit` — Nộp kết quả hoàn thành công việc.
- `POST /tasks/:id/approve` — Phê duyệt hoàn thành (`DIRECTOR` / reviewer hợp lệ).
- `POST /tasks/:id/request-revision` — Yêu cầu làm lại kèm nhận xét bắt buộc.
- `POST /tasks/:id/cancel` — Hủy công việc (hủy toàn bộ lịch nhắc chưa gửi).
- `GET /tasks/:id/history` — Lịch sử hoạt động của công việc.
- `GET /tasks/calendar` — Dữ liệu cho Calendar View theo khoảng ngày.
- `GET /tasks/kanban` — Dữ liệu nhóm theo trạng thái cho Kanban Board.

### 2.6. Subtasks (`/api/v1/tasks/:taskId/subtasks` & `/api/v1/subtasks`)
- `GET /tasks/:taskId/subtasks` — Danh sách công việc con của một công việc phòng ban.
- `POST /tasks/:taskId/subtasks` — Trưởng phòng tạo & giao công việc con cho nhân viên trong phòng (kiểm tra `deadline <= parent.currentDeadline`).
- `GET /subtasks/:id` — Chi tiết công việc con.
- `PATCH /subtasks/:id` — Cập nhật thông tin subtask (`DEPARTMENT_LEAD`).
- `POST /subtasks/:id/accept` — Nhân viên xác nhận nhận subtask.
- `PATCH /subtasks/:id/progress` — Nhân viên cập nhật tiến độ subtask.
- `POST /subtasks/:id/submit` — Nhân viên nộp kết quả subtask.
- `POST /subtasks/:id/approve` — Trưởng phòng duyệt hoàn thành subtask (không tự động hoàn thành task cha).
- `POST /subtasks/:id/request-revision` — Trưởng phòng yêu cầu nhân viên chỉnh sửa.

### 2.7. Task Files (`/api/v1/files`) — Triển khai chi tiết ở Lần 4
- `POST /tasks/:taskId/files` — Tải lên nhiều file (chọn `fileCategory`, tùy chọn `subtaskId` / `commentId`, kiểm tra magic bytes MIME + size).
- `GET /tasks/:taskId/files` — Danh sách metadata file của công việc.
- `GET /files/:id/download` — Tải xuống file có xác thực + kiểm tra quyền truy cập task + ghi `audit_logs`.
- `DELETE /files/:id` — Soft delete file (chỉ người tải lên, Trưởng phòng liên quan, Giám đốc hoặc Admin).

### 2.8. Comments (`/api/v1/tasks/:taskId/comments`)
- `GET /tasks/:taskId/comments` — Danh sách bình luận & phản hồi (phân trang).
- `POST /tasks/:taskId/comments` — Thêm bình luận / trả lời bình luận, hỗ trợ `@mentions` và đính kèm file.
- `PATCH /comments/:id` — Chỉnh sửa bình luận của chính mình.
- `DELETE /comments/:id` — Soft delete bình luận.

### 2.9. Approvals & Deadline Extensions (`/api/v1/approvals`)
- `GET /approvals` — Danh sách yêu cầu phê duyệt (chờ tôi duyệt / tôi đã gửi).
- `POST /tasks/:taskId/deadline-extensions` — Gửi yêu cầu gia hạn deadline công việc cha (bắt buộc có lý do).
- `POST /subtasks/:subtaskId/deadline-extensions` — Gửi yêu cầu gia hạn subtask (nếu vượt deadline cha sẽ tự động tạo luồng escalate lên Giám đốc).
- `POST /approvals/:id/approve` — Duyệt yêu cầu gia hạn (cập nhật `current_deadline`, ghi `task_history`, hủy & lập lại lịch nhắc BullMQ).
- `POST /approvals/:id/reject` — Từ chối yêu cầu gia hạn kèm lý do.

### 2.10. Deadlines & Reminders (`/api/v1/deadlines`) — Tự động hóa ở Lần 5
- `GET /deadlines/dashboard` — Tổng hợp 7 nhóm: hôm nay, trong 24h, trong 3 ngày, quá hạn, chờ tiếp nhận, chờ phê duyệt, có nguy cơ trễ hạn.
- `GET /tasks/:taskId/reminders` — Xem danh sách lịch nhắc đã lập / đã gửi / đã hủy của công việc.
- `GET /settings/reminders` & `PUT /settings/reminders` — Cấu hình các mốc nhắc, giờ hành chính (`SUPER_ADMIN`).
- `GET /settings/holidays` & `POST /settings/holidays` & `DELETE /settings/holidays/:id` — Quản lý ngày lễ.

### 2.11. Notifications (`/api/v1/notifications`)
- `GET /notifications` — Danh sách thông báo in-app (phân trang, lọc chưa đọc) + `unreadCount`.
- `PATCH /notifications/:id/read` — Đánh dấu đã đọc 1 thông báo.
- `PATCH /notifications/read-all` — Đánh dấu đã đọc tất cả.

### 2.12. Reports & Dashboards (`/api/v1/reports`)
- `GET /reports/dashboard` — Số liệu tổng quan tùy biến theo vai trò (`DIRECTOR`, `DEPARTMENT_LEAD`, `EMPLOYEE`).
- `GET /reports/performance` — Tỷ lệ hoàn thành đúng hạn / quá hạn, thời gian xử lý trung bình (tách riêng thời gian `WAITING`), số lần gia hạn theo phòng ban & nhân viên.
- `GET /reports/departments` — So sánh hiệu suất giữa các phòng ban.

### 2.13. Zalo OA Integration (`/api/v1/zalo`) — Triển khai ở Lần 6
- `GET /zalo/config` & `PUT /zalo/config` — Xem/cấu hình OA & chuyển đổi chế độ `MOCK` / `LIVE` (`SUPER_ADMIN`).
- `GET /zalo/oauth/url` & `GET /zalo/oauth/callback` — Kết nối OAuth chính thức Zalo OA.
- `POST /zalo/oauth/refresh` — Làm mới access token chủ động.
- `GET /zalo/employees` & `POST /zalo/employees/:userId/link` & `DELETE /zalo/employees/:userId/link` — Liên kết Zalo UID với nhân viên.
- `POST /zalo/test-send` — Gửi thử tin nhắn qua provider hiện hành (Mock/Live) & xem log.
- `GET /zalo/logs` — Nhật ký gửi thông báo (`notification_logs`).
- `POST /webhooks/zalo` — Nhận sự kiện webhook từ Zalo OA (xác thực chữ ký MAC/signature, cập nhật `is_following_oa` & `last_user_interaction_at`).

### 2.14. Audit Logs & System Settings (`/api/v1/audit-logs`, `/api/v1/settings`)
- `GET /audit-logs` — Tra cứu nhật ký bảo mật (lọc theo actor, action, resourceType, khoảng ngày; `SUPER_ADMIN` / `DIRECTOR`).
- `GET /settings` & `PUT /settings` — Quản lý cấu hình chung hệ thống (`SUPER_ADMIN`).
