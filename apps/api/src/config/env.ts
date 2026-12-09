import { z } from 'zod';

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : v === 'true' || v === '1'));

export const envSchema = z
  .object({
    APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
    PORT: z.coerce.number().int().default(4000),
    TZ: z.string().default('UTC'),
    APP_TZ: z.string().default('Asia/Seoul'),
    DATABASE_URL: z.string().min(1),
    DIRECT_DATABASE_URL: z.string().optional(),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL: z.string().default('14d'),
    OTP_HMAC_SECRET: z.string().min(32),
    WEB_ORIGIN: z.string().default('http://localhost:3000'),
    OWNER_ORIGIN: z.string().default('http://localhost:5173'),
    PAYMENT_PROVIDER: z.enum(['fake', 'toss']).default('fake'),
    PAYMENTS_LIVE_ENABLED: bool.default(false),
    TOSS_CLIENT_KEY: z.string().optional(),
    TOSS_SECRET_KEY: z.string().optional(),
    TOSS_WEBHOOK_SECRET: z.string().optional(),
    SMS_PROVIDER: z.enum(['console', 'solapi']).default('console'),
    SMS_API_KEY: z.string().optional(),
    SMS_SENDER: z.string().optional(),
    ALIMTALK_PROVIDER: z.enum(['console', 'solapi']).default('console'),
    ALIMTALK_API_KEY: z.string().optional(),
    ALIMTALK_SENDER_KEY: z.string().optional(),
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z.string().optional(),
    OFFLINE_MANIFEST_ENABLED: bool.default(false),
    SENTRY_DSN: z.string().optional(),
    R2_ACCOUNT_ID: z.string().optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_BUCKET: z.string().optional(),
    R2_PUBLIC_BASE_URL: z.string().optional(),
    OTP_FIXED_CODE: z.string().regex(/^\d{6}$/).optional(),
    STAGING_ALLOWED_PHONES: z.string().optional(),
    JOBS_ENABLED: bool.default(true),
  })
  .superRefine((env, ctx) => {
    // 11.1: production에서 개발 어댑터·테스트 우회가 설정되면 서버 시작을 실패시킨다.
    if (env.APP_ENV === 'production') {
      if (env.PAYMENT_PROVIDER === 'fake') ctx.addIssue({ code: 'custom', path: ['PAYMENT_PROVIDER'], message: 'fake PG is not allowed in production' });
      if (env.SMS_PROVIDER === 'console') ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'console SMS is not allowed in production' });
      if (env.ALIMTALK_PROVIDER === 'console') ctx.addIssue({ code: 'custom', path: ['ALIMTALK_PROVIDER'], message: 'console alimtalk is not allowed in production' });
      if (env.OTP_FIXED_CODE) ctx.addIssue({ code: 'custom', path: ['OTP_FIXED_CODE'], message: 'fixed OTP is not allowed in production' });
      if (!env.R2_BUCKET) ctx.addIssue({ code: 'custom', path: ['R2_BUCKET'], message: 'stub storage is not allowed in production' });
      if (env.TZ !== 'UTC') ctx.addIssue({ code: 'custom', path: ['TZ'], message: 'server TZ must be UTC' });
    }
    if (env.PAYMENTS_LIVE_ENABLED && env.APP_ENV !== 'production') {
      ctx.addIssue({ code: 'custom', path: ['PAYMENTS_LIVE_ENABLED'], message: 'live payments only in production' });
    }
    if (env.PAYMENT_PROVIDER === 'toss' && (!env.TOSS_SECRET_KEY || !env.TOSS_CLIENT_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['TOSS_SECRET_KEY'], message: 'toss keys required' });
    }
    if (env.PAYMENTS_LIVE_ENABLED && env.TOSS_SECRET_KEY && !env.TOSS_SECRET_KEY.startsWith('live_')) {
      ctx.addIssue({ code: 'custom', path: ['TOSS_SECRET_KEY'], message: 'live payments require a live_ secret key' });
    }
    if (!env.PAYMENTS_LIVE_ENABLED && env.TOSS_SECRET_KEY?.startsWith('live_')) {
      ctx.addIssue({ code: 'custom', path: ['TOSS_SECRET_KEY'], message: 'live_ key while PAYMENTS_LIVE_ENABLED=false' });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid environment:\n  ${msg}`);
  }
  const env = parsed.data;
  if (env.APP_ENV === 'local' || env.APP_ENV === 'test') {
    env.OTP_FIXED_CODE ??= '000000';
  }
  return env;
}

export const ENV = Symbol('ENV');
