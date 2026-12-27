export const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'SAFCO Giao Việc — Enterprise Task Management API',
    version: '1.0.0',
    description:
      'RESTful API cho Hệ thống Quản lý Giao việc Doanh nghiệp SAFCO (Phase 2 Core Backend).',
  },
  servers: [{ url: '/api/v1', description: 'API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Đăng nhập bằng email và mật khẩu',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', example: 'giamdoc@safco.vn' },
                  password: { type: 'string', example: 'Safco@2026' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Đăng nhập thành công' } },
      },
    },
    '/auth/refresh': {
      post: { tags: ['Auth'], summary: 'Xoay vòng refresh token', security: [], responses: { '200': { description: 'OK' } } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Thông tin tài khoản hiện tại', responses: { '200': { description: 'OK' } } },
    },
    '/users': {
      get: { tags: ['Users'], summary: 'Danh sách nhân viên', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Users'], summary: 'Tạo nhân viên (SUPER_ADMIN)', responses: { '201': { description: 'Created' } } },
    },
    '/departments': {
      get: { tags: ['Departments'], summary: 'Danh sách phòng ban', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Departments'], summary: 'Tạo phòng ban (SUPER_ADMIN)', responses: { '201': { description: 'Created' } } },
    },
    '/tasks': {
      get: { tags: ['Tasks'], summary: 'Danh sách công việc theo phạm vi quyền', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Tasks'], summary: 'Tạo công việc (DIRECT hoặc DEPARTMENT)', responses: { '201': { description: 'Created' } } },
    },
    '/tasks/{id}': {
      get: { tags: ['Tasks'], summary: 'Chi tiết công việc', responses: { '200': { description: 'OK' } } },
      patch: { tags: ['Tasks'], summary: 'Cập nhật thông tin công việc', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{id}/accept': {
      post: { tags: ['Tasks'], summary: 'Xác nhận tiếp nhận công việc', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{id}/progress': {
      patch: { tags: ['Tasks'], summary: 'Cập nhật tiến độ công việc', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{id}/submit': {
      post: { tags: ['Tasks'], summary: 'Nộp kết quả hoàn thành', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{id}/approve': {
      post: { tags: ['Tasks'], summary: 'Phê duyệt hoàn thành', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{id}/request-revision': {
      post: { tags: ['Tasks'], summary: 'Yêu cầu chỉnh sửa', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{taskId}/subtasks': {
      get: { tags: ['Subtasks'], summary: 'Danh sách công việc con', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Subtasks'], summary: 'Trưởng phòng chia công việc con', responses: { '201': { description: 'Created' } } },
    },
    '/tasks/{taskId}/files': {
      get: { tags: ['Files'], summary: 'Danh sách tệp đính kèm của công việc', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Files'], summary: 'Tải lên nhiều tệp (kiểm tra MIME thực tế & quét mã độc)', responses: { '201': { description: 'Created' } } },
    },
    '/files/{id}/download': {
      get: { tags: ['Files'], summary: 'Tải xuống tệp có xác thực & chống IDOR', responses: { '200': { description: 'Binary stream' } } },
    },
    '/files/{id}': {
      delete: { tags: ['Files'], summary: 'Xóa mềm tệp đính kèm', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{taskId}/deadline-extensions': {
      post: { tags: ['Approvals'], summary: 'Xin gia hạn deadline công việc cha', responses: { '201': { description: 'Created' } } },
    },
    '/subtasks/{subtaskId}/deadline-extensions': {
      post: { tags: ['Approvals'], summary: 'Xin gia hạn deadline công việc con (tự động escalate nếu vượt hạn cha)', responses: { '201': { description: 'Created' } } },
    },
    '/approvals/{id}/approve': {
      post: { tags: ['Approvals'], summary: 'Phê duyệt gia hạn deadline', responses: { '200': { description: 'OK' } } },
    },
    '/deadlines/dashboard': {
      get: { tags: ['Deadlines'], summary: 'Dashboard 7 nhóm deadline', responses: { '200': { description: 'OK' } } },
    },
    '/tasks/{taskId}/reminders': {
      get: { tags: ['Deadlines'], summary: 'Danh sách lịch nhắc tự động của công việc', responses: { '200': { description: 'OK' } } },
    },
    '/settings/reminders': {
      get: { tags: ['Deadlines'], summary: 'Xem cấu hình lịch nhắc tự động', responses: { '200': { description: 'OK' } } },
      put: { tags: ['Deadlines'], summary: 'Cập nhật cấu hình lịch nhắc tự động (SUPER_ADMIN)', responses: { '200': { description: 'OK' } } },
    },
    '/notifications': {
      get: { tags: ['Notifications'], summary: 'Danh sách thông báo in-app', responses: { '200': { description: 'OK' } } },
    },
    '/reports/dashboard': {
      get: { tags: ['Reports'], summary: 'Dashboard quản trị theo vai trò', responses: { '200': { description: 'OK' } } },
    },
    '/reports/performance': {
      get: { tags: ['Reports'], summary: 'Báo cáo hiệu suất đúng hạn / quá hạn', responses: { '200': { description: 'OK' } } },
    },
    '/audit-logs': {
      get: { tags: ['Audit'], summary: 'Nhật ký kiểm toán bảo mật', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/config': {
      get: { tags: ['Zalo Bot'], summary: 'Xem cấu hình Zalo Bot (Bot Safco Agent)', responses: { '200': { description: 'OK' } } },
      put: { tags: ['Zalo Bot'], summary: 'Cập nhật Zalo Bot Token & chế độ MOCK/LIVE (mã hóa AES-256-GCM)', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/verify': {
      post: { tags: ['Zalo Bot'], summary: 'Kiểm tra kết nối Zalo Bot qua API getMe', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/poll-updates': {
      post: { tags: ['Zalo Bot'], summary: 'Kéo tin nhắn mới gửi tới Bot qua getUpdates (dùng cho local dev)', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/webhook/register': {
      post: { tags: ['Zalo Bot'], summary: 'Đăng ký Webhook HTTPS với Zalo Bot (setWebhook)', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/employees': {
      get: { tags: ['Zalo Bot'], summary: 'Danh sách nhân viên & trạng thái liên kết Zalo chat_id', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/employees/{userId}/link': {
      post: { tags: ['Zalo Bot'], summary: 'Liên kết Zalo chat_id cho nhân viên', responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Zalo Bot'], summary: 'Hủy liên kết Zalo chat_id', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/test-send': {
      post: { tags: ['Zalo Bot'], summary: 'Gửi thử tin nhắn qua Zalo Bot sendMessage', responses: { '200': { description: 'OK' } } },
    },
    '/zalo/logs': {
      get: { tags: ['Zalo Bot'], summary: 'Nhật ký gửi thông báo đa kênh', responses: { '200': { description: 'OK' } } },
    },
    '/webhooks/zalo': {
      post: { tags: ['Zalo Bot'], summary: 'Nhận sự kiện Webhook Zalo Bot (xác thực X-Bot-Api-Secret-Token, hỗ trợ /link)', security: [], responses: { '200': { description: 'OK' } } },
    },
  },
};
