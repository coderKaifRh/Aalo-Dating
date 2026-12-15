import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '../.env' });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().optional().default(''),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  SESSION_SECRET: z.string().min(16).default('dev-session-secret-change-in-prod'),
  JWT_SECRET: z.string().min(16).default('dev-jwt-secret-change-in-prod'),
  BIOMETRIC_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'BIOMETRIC_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)')
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  AI_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  VERIFICATION_VIDEO_MAX_SIZE: z.coerce.number().int().positive().default(20 * 1024 * 1024), // 20 MB
  VERIFICATION_VIDEO_MAX_DURATION: z.coerce.number().int().positive().default(20), // seconds
  VERIFICATION_MEDIA_RETENTION_HOURS: z.coerce.number().int().positive().default(24),
  MAX_VERIFICATION_RETRIES: z.coerce.number().int().positive().default(5),
  MAX_CONCURRENT_INFERENCE: z.coerce.number().int().positive().default(2),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(): AppEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  if (parsed.data.NODE_ENV === 'production') {
    if (!parsed.data.SUPABASE_URL || !parsed.data.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production');
    }
    if (
      parsed.data.BIOMETRIC_ENCRYPTION_KEY ===
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    ) {
      throw new Error('Default BIOMETRIC_ENCRYPTION_KEY must not be used in production');
    }
  }
  return parsed.data;
}

export const env = loadEnv();
