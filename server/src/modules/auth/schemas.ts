import { z } from 'zod'

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, '邮箱过长')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, '邮箱格式不正确')

export const PasswordSchema = z
  .string()
  .min(8, '密码至少 8 位')
  .max(128, '密码过长')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), '密码需同时包含字母和数字')

export const CodeSchema = z.string().regex(/^\d{6}$/, '验证码为 6 位数字')

export const SendCodeSchema = z
  .object({
    email: EmailSchema,
    purpose: z.enum(['register', 'bind']),
  })
  .strict()

export const RegisterSchema = z
  .object({
    email: EmailSchema,
    password: PasswordSchema,
    code: CodeSchema,
  })
  .strict()

export const BindSchema = RegisterSchema

export const LoginSchema = z
  .object({
    email: EmailSchema,
    password: z.string().min(1, '请输入密码').max(128),
  })
  .strict()

export const ResetRequestSchema = z.object({ email: EmailSchema }).strict()

export const ResetConfirmSchema = z
  .object({
    email: EmailSchema,
    code: CodeSchema,
    newPassword: PasswordSchema,
  })
  .strict()
