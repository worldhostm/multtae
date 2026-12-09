import { Inject, Injectable } from '@nestjs/common';
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  OTP_HOURLY_LIMIT_PER_PHONE,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_INTERVAL_SEC,
  OTP_TTL_MINUTES,
  type OtpPurpose,
} from '@multtae/shared';
import { ENV, type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { DomainError } from '../common/errors/domain.error';
import { SMS_SENDER, type SmsSender } from '../notification/adapters/ports';

const IP_HOURLY_LIMIT = 30;
const DAILY_GLOBAL_LIMIT = 2000;

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  private hmac(challengeId: string, phone: string, purpose: string, code: string) {
    return createHmac('sha256', this.env.OTP_HMAC_SECRET).update(`${challengeId}|${phone}|${purpose}|${code}`).digest('hex');
  }

  /** 11.1: 번호·IP·기기별 재요청 간격, 시간당 한도, 일일 발송 한도를 DB로 관리 */
  private async consumeRateLimit(bucket: string, windowMs: number, limit: number, minIntervalSec = 0) {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; count: number; window_start: Date; last_sent_at: Date | null }[]>`
        SELECT id, count, window_start, last_sent_at FROM otp_rate_limits WHERE bucket = ${bucket} FOR UPDATE`;
      const row = rows[0];
      if (!row) {
        await tx.otpRateLimit.create({ data: { bucket, count: 1, windowStart: now, lastSentAt: now } });
        return;
      }
      const expired = now.getTime() - row.window_start.getTime() > windowMs;
      if (!expired && minIntervalSec && row.last_sent_at && now.getTime() - row.last_sent_at.getTime() < minIntervalSec * 1000) {
        throw new DomainError('OTP_RATE_LIMITED', `${minIntervalSec}초 후 다시 요청해 주세요`, { retryAfterSec: minIntervalSec });
      }
      if (!expired && row.count >= limit) {
        throw new DomainError('OTP_RATE_LIMITED', '인증번호 요청이 너무 많아요. 잠시 후 다시 시도해 주세요', { retryAfterSec: Math.ceil((windowMs - (now.getTime() - row.window_start.getTime())) / 1000) });
      }
      await tx.otpRateLimit.update({
        where: { id: row.id },
        data: expired ? { count: 1, windowStart: now, lastSentAt: now } : { count: { increment: 1 }, lastSentAt: now },
      });
    });
  }

  async request(phone: string, purpose: OtpPurpose, ip?: string) {
    const ipHash = ip ? createHash('sha256').update(ip).digest('hex').slice(0, 32) : null;
    await this.consumeRateLimit(`phone:${phone}`, 3_600_000, OTP_HOURLY_LIMIT_PER_PHONE, OTP_RESEND_INTERVAL_SEC);
    if (ipHash) await this.consumeRateLimit(`ip:${ipHash}`, 3_600_000, IP_HOURLY_LIMIT);
    await this.consumeRateLimit(`daily:${new Date().toISOString().slice(0, 10)}`, 86_400_000, DAILY_GLOBAL_LIMIT);

    if (this.env.APP_ENV === 'staging' && this.env.STAGING_ALLOWED_PHONES) {
      const allowed = this.env.STAGING_ALLOWED_PHONES.split(',').map((s) => s.trim());
      if (!allowed.includes(phone)) throw new DomainError('FORBIDDEN', '스테이징에서는 허용된 번호만 사용할 수 있어요');
    }

    const code = this.env.OTP_FIXED_CODE ?? String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.phoneVerification.create({ data: { phone, purpose, codeHmac: 'pending', expiresAt, ipHash } });
      return tx.phoneVerification.update({ where: { id: row.id }, data: { codeHmac: this.hmac(row.id, phone, purpose, code) } });
    });
    // 코드 원문은 DB·로그에 남기지 않는다. console 어댑터는 local/test 전용.
    await this.sms.sendSms(phone, `[물때예약] 인증번호 ${code} (${OTP_TTL_MINUTES}분 내 입력)`);
    return { challengeId: created.id, expiresAt, resendAfterSec: OTP_RESEND_INTERVAL_SEC };
  }

  /** 1회 소비·5회 실패 잠금. 성공 시 {phone, purpose} 반환. 실패 카운트는 롤백되지 않도록 커밋 후 throw */
  async verify(challengeId: string, code: string, expectedPurpose?: OtpPurpose) {
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; phone: string; purpose: OtpPurpose; code_hmac: string; expires_at: Date; attempts: number; consumed_at: Date | null }[]>`
        SELECT id, phone, purpose, code_hmac, expires_at, attempts, consumed_at FROM phone_verifications WHERE id = ${challengeId}::uuid FOR UPDATE`;
      const row = rows[0];
      if (!row || row.consumed_at) return { error: new DomainError('PHONE_VERIFY_INVALID', '인증번호가 올바르지 않아요') };
      if (expectedPurpose && row.purpose !== expectedPurpose) return { error: new DomainError('PHONE_VERIFY_INVALID', '인증 목적이 달라요') };
      if (row.attempts >= OTP_MAX_ATTEMPTS) return { error: new DomainError('PHONE_VERIFY_LOCKED', '인증 시도 횟수를 초과했어요. 인증번호를 다시 요청해 주세요') };
      if (row.expires_at < new Date()) return { error: new DomainError('PHONE_VERIFY_INVALID', '인증번호가 만료되었어요. 다시 요청해 주세요') };
      const expected = Buffer.from(this.hmac(row.id, row.phone, row.purpose, code));
      const actual = Buffer.from(row.code_hmac);
      const ok = expected.length === actual.length && timingSafeEqual(expected, actual);
      if (!ok) {
        await tx.phoneVerification.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
        const left = OTP_MAX_ATTEMPTS - row.attempts - 1;
        return { error: new DomainError(left <= 0 ? 'PHONE_VERIFY_LOCKED' : 'PHONE_VERIFY_INVALID', left <= 0 ? '인증 시도 횟수를 초과했어요' : `인증번호가 올바르지 않아요 (남은 횟수 ${left})`, { attemptsLeft: Math.max(0, left) }) };
      }
      await tx.phoneVerification.update({ where: { id: row.id }, data: { verifiedAt: new Date(), consumedAt: new Date() } });
      return { value: { phone: row.phone, purpose: row.purpose } };
    });
    if ('error' in result && result.error) throw result.error;
    return result.value!;
  }
}
