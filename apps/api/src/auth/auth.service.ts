import { Inject, Injectable } from '@nestjs/common';
import type { PhoneVerify } from '@multtae/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';
import { DomainError } from '../common/errors/domain.error';
import { ENV, type Env } from '../config/env';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async verify(input: PhoneVerify, deviceLabel?: string) {
    const { phone, purpose } = await this.otp.verify(input.challengeId, input.code);
    switch (purpose) {
      case 'SIGNUP': {
        const user = await this.prisma.user.upsert({
          where: { phone },
          create: { phone, name: input.name ?? null, phoneVerifiedAt: new Date() },
          update: { phoneVerifiedAt: new Date(), ...(input.name ? { name: input.name } : {}) },
        });
        if (user.deletedAt) throw new DomainError('FORBIDDEN', '탈퇴한 계정이에요');
        const refresh = await this.tokens.issueRefresh(user.id, deviceLabel);
        return { kind: 'user' as const, accessToken: this.tokens.signAccess(user), refresh, user: publicUser(user) };
      }
      case 'GUEST_BOOKING': {
        const s = this.tokens.signGuestSession(phone);
        return { kind: 'guest' as const, guestToken: s.token, expiresAt: s.expiresAt, phone };
      }
      case 'LOOKUP': {
        // 11.1: 전화번호만으로 목록을 돌려주지 않는다. 예약번호 추가 확인.
        if (!input.bookingNo) throw new DomainError('VALIDATION', '예약번호를 함께 입력해 주세요');
        const booking = await this.prisma.booking.findFirst({ where: { bookingNo: input.bookingNo.trim().toUpperCase(), guestPhone: phone }, select: { id: true } });
        if (!booking) throw new DomainError('NOT_FOUND', '해당 번호로 등록된 예약을 찾을 수 없어요');
        const t = this.tokens.signBookingAccess(booking.id, phone);
        return { kind: 'booking' as const, bookingToken: t.token, expiresAt: t.expiresAt, bookingId: booking.id };
      }
      case 'CLAIM_BUSINESS':
        throw new DomainError('VALIDATION', '업체 인수는 /owner/businesses/:id/claim 으로 요청해 주세요');
    }
  }

  async refresh(raw: string) {
    const { user, refresh } = await this.tokens.rotateRefresh(raw);
    return { accessToken: this.tokens.signAccess(user), refresh, user: publicUser(user) };
  }

  async logout(raw?: string) {
    if (raw) await this.tokens.revokeRefresh(raw);
  }

  cookieOptions(expires: Date) {
    const prod = this.env.APP_ENV === 'production' || this.env.APP_ENV === 'staging';
    return {
      httpOnly: true,
      secure: prod,
      sameSite: prod ? ('lax' as const) : ('none' as const),
      path: '/api/v1/auth',
      expires,
    };
  }

  allowedOrigins(): string[] {
    return [this.env.WEB_ORIGIN, this.env.OWNER_ORIGIN].filter(Boolean);
  }
}

export function publicUser(u: { id: string; name: string | null; phone: string; platformRole: 'USER' | 'ADMIN'; fontScale: number; marketingOptInAt: Date | null }) {
  return { id: u.id, name: u.name, phone: u.phone, platformRole: u.platformRole, fontScale: u.fontScale, marketingOptIn: !!u.marketingOptInAt };
}
