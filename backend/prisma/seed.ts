import { HierarchyLevel, PrismaClient, RoleCode, UserStatus, ZaloProviderMode } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const PERMISSIONS: Array<{ code: string; module: string; description: string }> = [
  { code: 'user:read', module: 'users', description: 'Xem danh sách & thông tin nhân viên' },
  { code: 'user:manage', module: 'users', description: 'Tạo, sửa, khóa, xóa nhân viên' },
  { code: 'department:read', module: 'departments', description: 'Xem danh sách phòng ban' },
  { code: 'department:manage', module: 'departments', description: 'Tạo, sửa phòng ban và gán trưởng phòng' },
  { code: 'role:read', module: 'roles', description: 'Xem vai trò và ma trận quyền' },
  { code: 'role:manage', module: 'roles', description: 'Cập nhật phân quyền hệ thống' },
  { code: 'task:read_all', module: 'tasks', description: 'Xem toàn bộ công việc toàn công ty' },
  { code: 'task:read_department', module: 'tasks', description: 'Xem công việc thuộc phòng ban phụ trách' },
  { code: 'task:read_own', module: 'tasks', description: 'Xem công việc được giao cho bản thân' },
  { code: 'task:create', module: 'tasks', description: 'Tạo và giao công việc trực tiếp hoặc cấp phòng ban' },
  { code: 'task:update', module: 'tasks', description: 'Chỉnh sửa thông tin công việc' },
  { code: 'task:cancel', module: 'tasks', description: 'Hủy công việc' },
  { code: 'task:approve', module: 'tasks', description: 'Phê duyệt hoàn thành hoặc yêu cầu làm lại công việc' },
  { code: 'subtask:create', module: 'subtasks', description: 'Chia công việc phòng ban thành subtask cho nhân viên' },
  { code: 'subtask:approve', module: 'subtasks', description: 'Phê duyệt hoàn thành subtask của nhân viên' },
  { code: 'approval:request', module: 'approvals', description: 'Gửi yêu cầu gia hạn deadline' },
  { code: 'approval:decide_parent', module: 'approvals', description: 'Duyệt gia hạn deadline công việc cha' },
  { code: 'approval:decide_subtask', module: 'approvals', description: 'Duyệt gia hạn deadline subtask' },
  { code: 'file:upload', module: 'files', description: 'Tải lên tệp đính kèm' },
  { code: 'file:download', module: 'files', description: 'Tải xuống tệp đính kèm trong phạm vi quyền' },
  { code: 'file:delete', module: 'files', description: 'Xóa tệp đính kèm' },
  { code: 'comment:create', module: 'comments', description: 'Bình luận và phản hồi trên công việc' },
  { code: 'report:company', module: 'reports', description: 'Xem báo cáo quản trị toàn công ty' },
  { code: 'report:department', module: 'reports', description: 'Xem báo cáo hiệu suất phòng ban' },
  { code: 'report:own', module: 'reports', description: 'Xem báo cáo tiến độ cá nhân' },
  { code: 'setting:manage', module: 'settings', description: 'Cấu hình hệ thống, giờ hành chính, ngày lễ, lịch nhắc' },
  { code: 'zalo:manage', module: 'zalo', description: 'Cấu hình kết nối Zalo Bot và liên kết nhân viên' },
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
    'subtask:create',
    'subtask:approve',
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
    'task:create',
    'task:update',
    'task:approve',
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

interface EmployeeSeedRow {
  employeeCode: string;
  fullName: string;
  jobTitle: string;
  departmentCode: string;
  hierarchyLevel: HierarchyLevel;
  email: string;
  role: RoleCode;
}

// 28 nhân viên chính thức theo bảng danh sách SAFCO
const EMPLOYEES_28: EmployeeSeedRow[] = [
  { employeeCode: 'SAF-0001', fullName: 'LÊ HOÀNG GIANG', jobTitle: 'Tổng giám đốc', departmentCode: 'BGD', hierarchyLevel: HierarchyLevel.SSS, email: 'lehoanggiang@safco.vn', role: RoleCode.DIRECTOR },
  { employeeCode: 'SAF-0002', fullName: 'TỐNG PHƯỚC THÀNH', jobTitle: 'Quản đốc xưởng', departmentCode: 'BGD', hierarchyLevel: HierarchyLevel.SS, email: 'tongphuocthanh@safco.vn', role: RoleCode.DIRECTOR },
  { employeeCode: 'SAF-0003', fullName: 'NGUYỄN THỊ NGUYÊN ĐOAN', jobTitle: 'Trưởng nhóm kế toán', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.S, email: 'nguyenthinhuyendoan@safco.vn', role: RoleCode.DEPARTMENT_LEAD },
  { employeeCode: 'SAF-0004', fullName: 'VÕ TRƯỜNG LÂM', jobTitle: 'Kế toán', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'votruonglam@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0005', fullName: 'NGUYỄN HUỲNH LAM', jobTitle: 'Kế toán', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenhuynhlam@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0006', fullName: 'NGUYỄN THỊ DIỄM TÚ', jobTitle: 'Kế toán', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenthidiemtu@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0007', fullName: 'NGUYỄN PHƯƠNG NGUYÊN', jobTitle: 'Kế toán', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenphuongnguyen@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0008', fullName: 'TRẦN PHÚC THỊNH', jobTitle: 'Thủ quỹ', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'tranphucthinh@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0009', fullName: 'NGUYỄN THU HÀ', jobTitle: 'QA/QC', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenthuha@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0010', fullName: 'NGUYỄN HUY THÀNH', jobTitle: 'IT', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenhuythanh@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0011', fullName: 'TRẦN NGỌC THẢO LINH', jobTitle: 'HR', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'tranngocthaolinh@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0012', fullName: 'LÊ THỊ THU HƯƠNG', jobTitle: 'Thủ kho (HK)', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'lethithuhuong@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0013', fullName: 'NGUYỄN THỊ THANH NGÂN', jobTitle: 'Kế toán', departmentCode: 'KT_TH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenthithanhngan@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0014', fullName: 'PHAN THỊ MỘNG AN', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.S, email: 'phanthimongan@safco.vn', role: RoleCode.DEPARTMENT_LEAD },
  { employeeCode: 'SAF-0015', fullName: 'NGUYỄN THỊ LAN HƯỜNG', jobTitle: 'Nhận đơn', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.S, email: 'nguyenthilanhuong@safco.vn', role: RoleCode.DEPARTMENT_LEAD },
  { employeeCode: 'SAF-0016', fullName: 'MÃ TRÍ HẢI', jobTitle: 'Kinh doanh', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.S, email: 'matrihai@safco.vn', role: RoleCode.DEPARTMENT_LEAD },
  { employeeCode: 'SAF-0017', fullName: 'NGUYỄN HOÀNG THỤC ĐOAN', jobTitle: 'Nhận đơn', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenhoangthucdoan@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0018', fullName: 'PHẠM VÕ THANH PHONG', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'phamvothanhphong@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0019', fullName: 'TRẦN THỊ HUỆ', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'tranthihue@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0020', fullName: 'PHẠM TRỌNG LUẬT', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'phamtrongluat@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0021', fullName: 'NGUYỄN MINH CƯỜNG', jobTitle: 'CSKH', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenminhcuong@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0022', fullName: 'NGUYỄN MINH LUÂN', jobTitle: 'CSKH', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenminhluan@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0023', fullName: 'TRỊNH TUẤN KIỆT', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'trinhtuankiet@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0024', fullName: 'TRẦN THỊ CẨM GIANG', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'tranthicamgiang@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0025', fullName: 'NGUYỄN VĂN TIẾN', jobTitle: 'Cung ứng', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenvantien@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0026', fullName: 'NGUYỄN KIM HIỀN', jobTitle: 'QA/QC', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenkimhien@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0027', fullName: 'NGUYỄN THỊ DUY LINH', jobTitle: 'Thủ kho (RCQ)', departmentCode: 'XUONG_SO_CHE', hierarchyLevel: HierarchyLevel.STAFF, email: 'nguyenthiduylinh@safco.vn', role: RoleCode.EMPLOYEE },
  { employeeCode: 'SAF-0028', fullName: 'PHẠM THỊ HỒNG HOA', jobTitle: 'Phó quản đốc', departmentCode: 'KINH_DOANH', hierarchyLevel: HierarchyLevel.S, email: 'phamthihonghoa@safco.vn', role: RoleCode.DEPARTMENT_LEAD },
];

async function main() {
  console.log('🌱 Seeding SAFCO Giao Việc database (28 SAFCO employees + 4 departments)...');

  // 1. Roles
  const roleDefinitions: Array<{ code: RoleCode; name: string; description: string }> = [
    { code: RoleCode.SUPER_ADMIN, name: 'Quản trị hệ thống', description: 'Toàn quyền cấu hình hệ thống, nhân sự, phòng ban, Zalo Bot' },
    { code: RoleCode.DIRECTOR, name: 'Ban Giám Đốc (SSS / SS)', description: 'Giao việc toàn công ty (cá nhân & phòng ban), duyệt kết quả & gia hạn' },
    { code: RoleCode.DEPARTMENT_LEAD, name: 'Quản lý (S)', description: 'Giao việc cá nhân/phòng ban, chia subtask cho cấp dưới, xác nhận mượn người' },
    { code: RoleCode.EMPLOYEE, name: 'Nhân viên', description: 'Nhận việc từ cấp trên, cập nhật tiến độ, tải file kết quả và nộp nghiệm thu' },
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

  const passwordHash = await bcrypt.hash('Safco@2026', 10);

  // Soft-remove legacy mock sample accounts so only real SAFCO accounts + technical admin remain
  const legacyEmails = [
    'giamdoc@safco.vn',
    'truongphong.it@safco.vn',
    'truongphong.cungung@safco.vn',
    'nhanvien1@safco.vn',
    'nhanvien2@safco.vn',
    'nhanvien.cungung@safco.vn',
  ];
  await prisma.user.updateMany({
    where: { email: { in: legacyEmails } },
    data: { deletedAt: new Date(), status: UserStatus.INACTIVE },
  });

  // Ensure technical SUPER_ADMIN exists
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@safco.vn' },
    update: {
      employeeCode: 'SAF-ADMIN',
      fullName: 'Quản trị Hệ thống',
      jobTitle: 'Quản trị viên hệ thống',
      hierarchyLevel: HierarchyLevel.SSS,
      status: UserStatus.ACTIVE,
      deletedAt: null,
    },
    create: {
      employeeCode: 'SAF-ADMIN',
      fullName: 'Quản trị Hệ thống',
      jobTitle: 'Quản trị viên hệ thống',
      hierarchyLevel: HierarchyLevel.SSS,
      email: 'admin@safco.vn',
      passwordHash,
      status: UserStatus.ACTIVE,
    },
  });
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: adminUser.id, roleId: rolesByCode.get(RoleCode.SUPER_ADMIN)! } },
    update: {},
    create: { userId: adminUser.id, roleId: rolesByCode.get(RoleCode.SUPER_ADMIN)! },
  });

  // 3. Upsert all 28 real SAFCO employees (clear old SAF-0001..SAF-0028 email collisions first if needed)
  const usersByCode = new Map<string, number>();
  for (const emp of EMPLOYEES_28) {
    // Check if employeeCode was previously held by another email (e.g. legacy seed)
    const oldByCode = await prisma.user.findUnique({ where: { employeeCode: emp.employeeCode } });
    if (oldByCode && oldByCode.email !== emp.email) {
      await prisma.user.update({
        where: { id: oldByCode.id },
        data: { employeeCode: `LEGACY-${oldByCode.id}`, deletedAt: new Date(), status: UserStatus.INACTIVE },
      });
    }

    const user = await prisma.user.upsert({
      where: { email: emp.email },
      update: {
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        jobTitle: emp.jobTitle,
        hierarchyLevel: emp.hierarchyLevel,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
      create: {
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        jobTitle: emp.jobTitle,
        hierarchyLevel: emp.hierarchyLevel,
        email: emp.email,
        passwordHash,
        status: UserStatus.ACTIVE,
      },
    });
    usersByCode.set(emp.employeeCode, user.id);

    const targetRoleId = rolesByCode.get(emp.role)!;
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: targetRoleId } });
  }

  // Soft-remove legacy mock departments
  await prisma.department.updateMany({
    where: { code: { in: ['IT', 'CUNG_UNG', 'KE_TOAN'] } },
    data: { isActive: false, deletedAt: new Date() },
  });

  // 4. Upsert the 4 real SAFCO departments
  const deptDefs = [
    {
      code: 'BGD',
      name: 'BAN GIÁM ĐỐC',
      description: 'Ban Tổng Giám đốc & Quản đốc xưởng điều hành toàn công ty SAFCO',
      leadEmployeeCode: 'SAF-0001', // LÊ HOÀNG GIANG (SSS)
    },
    {
      code: 'KT_TH',
      name: 'PHÒNG KẾ TOÁN - TỔNG HỢP',
      description: 'Kế toán, Thủ quỹ, QA/QC, IT, HR và Thủ kho (HK)',
      leadEmployeeCode: 'SAF-0003', // NGUYỄN THỊ NGUYÊN ĐOAN (S)
    },
    {
      code: 'KINH_DOANH',
      name: 'PHÒNG KINH DOANH',
      description: 'Kinh doanh, Nhận đơn, Cung ứng, CSKH, QA/QC và Phó quản đốc',
      leadEmployeeCode: 'SAF-0014', // PHAN THỊ MỘNG AN (S) - cùng 3 S khác trong phòng
    },
    {
      code: 'XUONG_SO_CHE',
      name: 'XƯỞNG SƠ CHẾ',
      description: 'Bộ phận sản xuất, sơ chế & Thủ kho (RCQ)',
      leadEmployeeCode: 'SAF-0002', // TỐNG PHƯỚC THÀNH (SS - Quản đốc xưởng)
    },
  ];

  const deptsByCode = new Map<string, number>();
  for (const d of deptDefs) {
    const leadUserId = usersByCode.get(d.leadEmployeeCode)!;
    const dept = await prisma.department.upsert({
      where: { code: d.code },
      update: {
        name: d.name,
        description: d.description,
        leadUserId,
        isActive: true,
        deletedAt: null,
      },
      create: {
        code: d.code,
        name: d.name,
        description: d.description,
        leadUserId,
        isActive: true,
      },
    });
    deptsByCode.set(d.code, dept.id);
  }

  // Assign each of the 28 employees to their exact department
  for (const emp of EMPLOYEES_28) {
    const userId = usersByCode.get(emp.employeeCode)!;
    const deptId = deptsByCode.get(emp.departmentCode)!;
    await prisma.departmentMember.deleteMany({ where: { userId } });
    await prisma.departmentMember.create({
      data: { departmentId: deptId, userId, isPrimary: true },
    });
  }

  // 5. System Settings
  const settingsSeed = [
    {
      settingKey: 'work_hours',
      category: 'WORK_HOURS',
      description: 'Giờ hành chính SAFCO (Asia/Ho_Chi_Minh, Thứ 2 - Thứ 7)',
      settingValue: {
        timezone: 'Asia/Ho_Chi_Minh',
        workingDays: [1, 2, 3, 4, 5, 6],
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
      update: { settingValue: s.settingValue, category: s.category, description: s.description, updatedBy: adminUser.id },
      create: { ...s, updatedBy: adminUser.id },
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
        createdBy: adminUser.id,
      },
    });
  }

  // 7. Zalo Bot record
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

  console.log('✅ Seed completed: 28 employees, 4 departments, SSS/SS/S/STAFF hierarchy!');
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
