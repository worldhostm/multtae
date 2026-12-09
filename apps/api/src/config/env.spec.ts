import { describe, expect, it } from 'vitest';
import { validateEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), OTP_HMAC_SECRET: 'c'.repeat(32),
};

describe('validateEnv (11.1 production guards)', () => {
  it('local defaults: fake PG, console SMS, fixed OTP 000000', () => {
    const env = validateEnv({ ...base, APP_ENV: 'local' });
    expect(env.PAYMENT_PROVIDER).toBe('fake');
    expect(env.OTP_FIXED_CODE).toBe('000000');
    expect(env.PAYMENTS_LIVE_ENABLED).toBe(false);
  });
  it('production refuses dev adapters and fixed OTP', () => {
    expect(() => validateEnv({ ...base, APP_ENV: 'production' })).toThrow(/fake PG|console/);
    expect(() => validateEnv({ ...base, APP_ENV: 'production', PAYMENT_PROVIDER: 'toss', TOSS_CLIENT_KEY: 'test_ck', TOSS_SECRET_KEY: 'test_sk', SMS_PROVIDER: 'solapi', ALIMTALK_PROVIDER: 'solapi', OTP_FIXED_CODE: '000000' })).toThrow(/fixed OTP/);
  });
  it('production with real adapters and test keys passes while live is off', () => {
    const env = validateEnv({ ...base, APP_ENV: 'production', PAYMENT_PROVIDER: 'toss', TOSS_CLIENT_KEY: 'test_ck', TOSS_SECRET_KEY: 'test_sk', SMS_PROVIDER: 'solapi', ALIMTALK_PROVIDER: 'solapi', R2_BUCKET: 'b' });
    expect(env.OTP_FIXED_CODE).toBeUndefined();
  });
  it('live payments require production and a live_ key; live key with live off is rejected', () => {
    expect(() => validateEnv({ ...base, APP_ENV: 'staging', PAYMENTS_LIVE_ENABLED: 'true' })).toThrow(/live payments only in production/);
    expect(() => validateEnv({ ...base, APP_ENV: 'production', PAYMENT_PROVIDER: 'toss', TOSS_CLIENT_KEY: 'live_ck', TOSS_SECRET_KEY: 'live_sk', SMS_PROVIDER: 'solapi', ALIMTALK_PROVIDER: 'solapi', R2_BUCKET: 'b' })).toThrow(/live_ key while/);
    expect(() => validateEnv({ ...base, APP_ENV: 'production', PAYMENTS_LIVE_ENABLED: 'true', PAYMENT_PROVIDER: 'toss', TOSS_CLIENT_KEY: 'live_ck', TOSS_SECRET_KEY: 'test_sk', SMS_PROVIDER: 'solapi', ALIMTALK_PROVIDER: 'solapi', R2_BUCKET: 'b' })).toThrow(/require a live_/);
  });
});
