import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname =
  typeof import.meta !== 'undefined' && import.meta.url
    ? path.dirname(fileURLToPath(import.meta.url))
    : process.cwd();
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  INSTANCE_ID: z.string().default('api-1'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  SUPABASE_URL: z.string().url().optional().or(z.literal('')),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  DATABASE_URL: z.string().optional().default(''),
  SUPER_HOST_EMAIL: z.string().email().default('kvvsn232@gmail.com'),
  SUPER_HOST_BOOTSTRAP_TOKEN: z.string().optional().default(''),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  RAZORPAY_MODE: z.enum(['test', 'live']).default('test'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  SENTRY_DSN: z.string().optional().default(''),
  CODE_SANDBOX_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(3000),
  CODE_SANDBOX_MAX_OUTPUT_BYTES: z.coerce.number().int().min(1024).max(262144).default(65536),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    env.SUPABASE_URL &&
      !env.SUPABASE_URL.includes('your-project-ref') &&
      env.SUPABASE_ANON_KEY &&
      !env.SUPABASE_ANON_KEY.includes('your-supabase') &&
      env.SUPABASE_SERVICE_ROLE_KEY &&
      !env.SUPABASE_SERVICE_ROLE_KEY.includes('your-supabase')
  );
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    env.RAZORPAY_KEY_ID &&
      !env.RAZORPAY_KEY_ID.includes('xxxxxxxx') &&
      env.RAZORPAY_KEY_SECRET &&
      !env.RAZORPAY_KEY_SECRET.includes('your_razorpay')
  );
}
