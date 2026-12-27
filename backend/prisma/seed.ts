import { PrismaClient, RoleCode, UserStatus, ZaloProviderMode } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const PERMISSIONS: Array<{ code: string; module: string; description: string }> = [
  // Users
  { code: 'user:read', module: 'users', description: 'Xem danh sách & thông tin nhân viên' },
  { code: 'user:manage', module: 'users', description: 'Tạo, sửa, khóa, xóa nhân viên' },
  // Departments
  { code: 'department:read', module: 'departments', description: 'Xem danh sách phòng ban' },
  { code: 'department:manage', module: 'departments', description: 'Tạo, sửa phòng ban và gán trưởng phòng' },
  // Roles
  { code: 'role:read', module: 'roles', description: 'Xem vai trò và ma trận quyền' },
  { code: 'role:manage', module: 'roles', description: 'Cập nhật phân quyền hệ thống' },
  // Tasks
  { code: 'task:read_all', module: 'tasks', description: 'Xem toàn bộ công việc toàn công ty' },
  { code: 'task:read_department', module: 'tasks', description: 'Xem công việc thuộc phòng ban phụ trách' },
  { code: 'task:read_own', module: 'tasks', description: 'Xem công việc được giao cho bản thân' },
  { code: 'task:create', module: 'tasks', description: 'Tạo và giao công việc trực tiếp hoặc cấp phòng ban' },
  { code: 'task:update', module: 'tasks', description: 'Chỉnh sửa thông tin công việc' },
  { code: 'task:cancel', module: 'tasks', description: 'Hủy công việc' },
  { code: 'task:approve', module: 'tasks', description: 'Phê duyệt hoàn thành hoặc yêu cầu làm lại công việc' },
  // Subtasks
  { code: 'subtask:create', module: 'subtasks', description: 'Chia công việc phòng ban thành subtask cho nhân viên' },
  { code: 'subtask:approve', module: 'subtasks', description: 'Phê duyệt hoàn thành subtask của nhân viên' },
  // Approvals
  { code: 'approval:request', module: 'approvals', description: 'Gửi yêu cầu gia hạn deadline' },
  { code: 'approval:decide_parent', module: 'approvals', description: 'Duyệt gia hạn deadline công việc cha' },
  { code: 'approval:decide_subtask', module: 'approvals', description: 'Duyệt gia hạn deadline subtask' },
  // Files
  { code: 'file:upload', module: 'files', description: 'Tải lên tệp đính kèm' },
  { code: 'file:download', module: 'files', description: 'Tải xuống tệp đính kèm trong phạm vi quyền' },
  { code: 'file:delete', module: 'files', description: 'Xóa tệp đính kèm' },
  // Comments
  { code: 'comment:create', module: 'comments', description: 'Bình luận và phản hồi trên công việc' },
  // Reports
  { code: 'report:company', module: 'reports', description: 'Xem báo cáo quản trị toàn công ty' },
  { code: 'report:department', module: 'reports', description: 'Xem báo cáo hiệu suất phòng ban' },
  { code: 'report:own', module: 'reports', description: 'Xem báo cáo tiến độ cá nhân' },
  // Settings, Zalo & Audit
  { code: 'setting:manage', module: 'settings', description: 'Cấu hình hệ thống, giờ hành chính, ngày lễ, lịch nhắc' },
  { code: 'zalo:manage', module: 'zalo', description: 'Cấu hình kết nối Zalo OA và liên kết UID nhân viên' },
  { code: 'audit:read', module: 'audit', description: 'Tra cứu nhật ký kiểm toán bảo mật' },
];

const ROLE_PERMISSION_MAP: Record<RoleCode, string[]> = {
  SUPER_ADMIN: PERMISSIONS.map((p) => p.code),
  DIRECTOR: [
    'user:read',
    'department:read',
    'role:read',
    'task:read_all',
    'task:read_department',
    'task:read_own',
    'task:create',
    'task:update',
    'task:cancel',
    'task:approve',
    'approval:request',
    'approval:decide_parent',
    'approval:decide_subtask',
    'file:upload',
    'file:download',
    'file:delete',
    'comment:create',
    'report:company',
    'report:department',
    'report:own',
    'audit:read',
  ],
  DEPARTMENT_LEAD: [
    'user:read',
    'department:read',
    'task:read_department',
    'task:read_own',
    'task:update',
    'subtask:create',
    'subtask:approve',
    'approval:request',
    'approval:decide_subtask',
    'file:upload',
    'file:download',
    'file:delete',
    'comment:create',
    'report:department',
    'report:own',
  ],
  EMPLOYEE: [
    'user:read',
    'department:read',
    'task:read_own',
    'approval:request',
    'file:upload',
    'file:download',
    'comment:create',
    'report:own',
  ],
};

async function main() {
  console.log('🌱 Seeding SAFCO Giao Việc database...');

  // 1. Roles
  const roleDefinitions: Array<{ code: RoleCode; name: string; description: string }> = [
    { code: RoleCode.SUPER_ADMIN, name: 'Quản trị hệ thống', description: 'Toàn quyền cấu hình hệ thống, nhân sự, phòng ban, Zalo OA' },
    { code: RoleCode.DIRECTOR, name: 'Ban Giám Đốc', description: 'Giao việc toàn công ty, duyệt kết quả & gia hạn deadline, xem báo cáo tổng hợp' },
    { code: RoleCode.DEPARTMENT_LEAD, name: 'Trưởng phòng', description: 'Tiếp nhận việc phòng ban, chia subtask cho nhân viên, giám sát & báo cáo tiến độ' },
    { code: RoleCode.EMPLOYEE, name: 'Nhân viên', description: 'Nhận việc, cập nhật tiến độ, tải file kết quả và nộp nghiệm thu' },
  ];

  const rolesByCode = new Map<RoleCode, number>();
  for (const r of roleDefinitions) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: r,
    });
    rolesByCode.set(r.code, role.id);
  }

  // 2. Permissions & RolePermissions
  const permissionsByCode = new Map<string, number>();
  for (const p of PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permissionsByCode.set(p.code, perm.id);
  }

  for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSION_MAP) as Array<[RoleCode, string[]]>) {
    const roleId = rolesByCode.get(roleCode)!;
    for (const code of permCodes) {
      const permissionId = permissionsByCode.get(code)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }

  // 3. Default Users (password: Safco@2026)
  const passwordHash = await bcrypt.hash('Safco@2026', 10);

  const usersSeed = [
    { employeeCode: 'SAF-0001', fullName: 'Quản trị Hệ thống', email: 'admin@safco.vn', phone: '0901000001', role: RoleCode.SUPER_ADMIN },
    { employeeCode: 'SAF-0002', fullName: 'Nguyễn Minh Hùng (Giám Đốc)', email: 'giamdoc@safco.vn', phone: '0901000002', role: RoleCode.DIRECTOR },
    { employeeCode: 'SAF-0003', fullName: 'Trần Quang Huy (TP IT)', email: 'truongphong.it@safco.vn', phone: '0901000003', role: RoleCode.DEPARTMENT_LEAD },
    { employeeCode: 'SAF-0004', fullName: 'Lê Thị Thu Hà (TP Cung ứng)', email: 'truongphong.cungung@safco.vn', phone: '0901000004', role: RoleCode.DEPARTMENT_LEAD },
    { employeeCode: 'SAF-0005', fullName: 'Phạm Hoàng Nam (NV IT)', email: 'nhanvien1@safco.vn', phone: '0901000005', role: RoleCode.EMPLOYEE },
    { employeeCode: 'SAF-0006', fullName: 'Võ Thị Lan Anh (NV IT)', email: 'nhanvien2@safco.vn', phone: '0901000006', role: RoleCode.EMPLOYEE },
    { employeeCode: 'SAF-0007', fullName: 'Đỗ Văn Tuấn (NV Cung ứng)', email: 'nhanvien.cungung@safco.vn', phone: '0901000007', role: RoleCode.EMPLOYEE },
  ];

  const usersByEmail = new Map<string, number>();
  for (const u of usersSeed) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { fullName: u.fullName, phone: u.phone, status: UserStatus.ACTIVE },
      create: {
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        passwordHash,
        status: UserStatus.ACTIVE,
      },
    });
    usersByEmail.set(u.email, user.id);

    const roleId = rolesByCode.get(u.role)!;
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId } },
      update: {},
      create: { userId: user.id, roleId },
    });
  }

  // 4. Departments & Members
  const deptSeed = [
    {
      code: 'BGD',
      name: 'Ban Giám Đốc',
      description: 'Điều hành chiến lược và phê duyệt công việc toàn công ty SAFCO',
      leadEmail: 'giamdoc@safco.vn',
      members: ['giamdoc@safco.vn'],
    },
    {
      code: 'IT',
      name: 'Phòng Công nghệ Thông tin',
      description: 'Vận hành ERP, phần mềm nội bộ, hạ tầng và dữ liệu quản trị',
      leadEmail: 'truongphong.it@safco.vn',
      members: ['truongphong.it@safco.vn', 'nhanvien1@safco.vn', 'nhanvien2@safco.vn', 'admin@safco.vn'],
    },
    {
      code: 'CUNG_UNG',
      name: 'Phòng Cung ứng & Thu mua',
      description: 'Quản lý nhà cung cấp, đơn mua hàng PO, kiểm soát giá mua',
      leadEmail: 'truongphong.cungung@safco.vn',
      members: ['truongphong.cungung@safco.vn', 'nhanvien.cungung@safco.vn'],
    },
    {
      code: 'KE_TOAN',
      name: 'Phòng Kế toán',
      description: 'Kế toán quản trị, công nợ, giá thành bếp ăn và báo cáo tài chính',
      leadEmail: 'giamdoc@safco.vn',
      members: [],
    },
  ];

  for (const d of deptSeed) {
    const leadUserId = usersByEmail.get(d.leadEmail) ?? null;
    const dept = await prisma.department.upsert({
      where: { code: d.code },
      update: { name: d.name, description: d.description, leadUserId, isActive: true },
      create: {
        code: d.code,
        name: d.name,
        description: d.description,
        leadUserId,
        isActive: true,
      },
    });

    for (const memberEmail of d.members) {
      const userId = usersByEmail.get(memberEmail)!;
      await prisma.departmentMember.upsert({
        where: { departmentId_userId: { departmentId: dept.id, userId } },
        update: { isPrimary: true },
        create: { departmentId: dept.id, userId, isPrimary: true },
      });
    }
  }

  // 5. System Settings (Working Hours, Reminder Schedule, File Limits)
  const adminId = usersByEmail.get('admin@safco.vn')!;
  const settingsSeed = [
    {
      settingKey: 'work_hours',
      category: 'WORK_HOURS',
      description: 'Giờ hành chính SAFCO (Asia/Ho_Chi_Minh, Thứ 2 - Thứ 7)',
      settingValue: {
        timezone: 'Asia/Ho_Chi_Minh',
        workingDays: [1, 2, 3, 4, 5, 6], // 1=Mon .. 6=Sat, 0=Sun off
        shifts: [
          { start: '08:00', end: '12:00' },
          { start: '13:00', end: '17:00' },
        ],
      },
    },
    {
      settingKey: 'reminder_schedule',
      category: 'REMINDER_SCHEDULE',
      description: 'Lịch nhắc deadline tự động mặc định',
      settingValue: {
        assignedImmediate: true,
        unacceptedWorkingHours: 2,
        beforeDeadlineHours: [24, 3],
        atDeadline: true,
        overdueDays: [1, 3],
      },
    },
    {
      settingKey: 'file_limits',
      category: 'FILE_LIMITS',
      description: 'Giới hạn dung lượng tải lên theo nhóm định dạng (MB)',
      settingValue: {
        maxDocumentMb: 25,
        maxMediaMb: 100,
        maxFilesPerUpload: 10,
      },
    },
  ];

  for (const s of settingsSeed) {
    await prisma.systemSetting.upsert({
      where: { settingKey: s.settingKey },
      update: { settingValue: s.settingValue, category: s.category, description: s.description, updatedBy: adminId },
      create: { ...s, updatedBy: adminId },
    });
  }

  // 6. Vietnam Holidays 2026-2027
  const holidaysSeed = [
    { date: '2026-01-01', name: 'Tết Dương lịch 2026', isRecurring: true },
    { date: '2026-04-26', name: 'Giỗ Tổ Hùng Vương 2026', isRecurring: false },
    { date: '2026-04-30', name: 'Ngày Giải phóng miền Nam 30/4', isRecurring: true },
    { date: '2026-05-01', name: 'Ngày Quốc tế Lao động 1/5', isRecurring: true },
    { date: '2026-09-02', name: 'Ngày Quốc khánh 2/9', isRecurring: true },
    { date: '2027-01-01', name: 'Tết Dương lịch 2027', isRecurring: true },
  ];

  for (const h of holidaysSeed) {
    await prisma.holiday.upsert({
      where: { holidayDate: new Date(`${h.date}T00:00:00.000Z`) },
      update: { name: h.name, isRecurring: h.isRecurring },
      create: {
        holidayDate: new Date(`${h.date}T00:00:00.000Z`),
        name: h.name,
        isRecurring: h.isRecurring,
        createdBy: adminId,
      },
    });
  }

  // 7. Default Zalo Bot record (Bot Safco Agent — no Zalo OA needed)
  await prisma.zaloAccount.upsert({
    where: { oaId: '2654916797201548653' },
    update: { oaName: 'Bot Safco Agent', appId: 'bot.wUeLkIyj' },
    create: {
      oaId: '2654916797201548653',
      oaName: 'Bot Safco Agent',
      appId: 'bot.wUeLkIyj',
      providerMode: ZaloProviderMode.MOCK,
      isActive: true,
    },
  });

  console.log('✅ Seed completed successfully!');
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
