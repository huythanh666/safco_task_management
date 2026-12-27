import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    email: z.string().min(2, 'Vui lòng nhập tên đăng nhập').max(150).trim().toLowerCase(),
    password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự'),
  }),
});

export const refreshSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(10).optional(),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(6),
    newPassword: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự'),
  }),
});
