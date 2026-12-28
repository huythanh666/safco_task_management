import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_TIMEZONE: z.string().default('Asia/Ho_Chi_Minh'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  REDIS_URL: z.string().optional().default(''),
  REDIS_HOST: z.string().default('127.0.0.1'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  ENCRYPTION_KEY: z.string().min(32).default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  STORAGE_PROVIDER: z.enum(['LOCAL', 'S3']).default('LOCAL'),
  LOCAL_STORAGE_DIR: z.string().default('../storage/uploads'),
  MAX_DOCUMENT_SIZE_MB: z.coerce.number().positive().default(25),
  MAX_MEDIA_SIZE_MB: z.coerce.number().positive().default(100),
  ZALO_PROVIDER_MODE: z.enum(['MOCK', 'LIVE']).default('MOCK'),
  ZALO_BOT_TOKEN: z.string().optional().default(''),
  ZALO_BOT_WEBHOOK_SECRET: z.string().optional().default(''),
  ZALO_BOT_INVITE_URL: z.string().optional().default('https://bot.zaloplatforms.com/groups/invite/bot.wUeLkIyj'),
  RENDER_EXTERNAL_URL: z.string().optional().default(''),
  KEEPALIVE_URL: z.string().optional().default(''),
  KEEPALIVE_INTERVAL_MINUTES: z.coerce.number().int().positive().default(10),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
