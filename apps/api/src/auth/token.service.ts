import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { BOOKING_ACCESS_MINUTES, GUEST_SESSION_MINUTES } from '@multtae/shared';
import { ENV, type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import type { Principal } from './principal';
import { DomainError } from '../common/errors/domain.error';

interface AccessClaims { sub: string; typ: 'access'; role: 'USER' | 'ADMIN'; phone: string }
interface GuestClaims { sub: string; typ: 'guest'; phone: string }
interface BookingClaims { sub: string; typ: 'booking'; phone: string }
type Claims = AccessClaims | GuestClaims | BookingClaims;

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  signAccess(user: { id: string; platformRole: 'USER' | 'ADMIN'; phone: string }) {
    const claims: AccessClaims = { sub: user.id, typ: 'access', role: user.platformRole, phone: user.phone };
    return this.jwt.sign(claims, { secret: this.env.JWT_ACCESS_SECRET, expiresIn: this.env.JWT_ACCESS_TTL as any });
  }

  /** 11.1: 비회원 인증 직후 10분짜리 홀드 생성용 세션 */
  signGuestSession(phone: string) {
    const claims: GuestClaims = { sub: randomUUID(), typ: 'guest', phone };
    const expiresAt = new Date(Date.now() + GUEST_SESSION_MINUTES * 60_000);
    return { token: this.jwt.sign(claims, { secret: this.env.JWT_ACCESS_SECRET, expiresIn: `${GUEST_SESSION_MINUTES}m` }), expiresAt };
  }

  /** 11.1: bookingId 한정 15분 access */
  signBookingAccess(bookingId: string, phone: string) {
    const claims: BookingClaims = { sub: bookingId, typ: 'booking', phone };
    const expiresAt = new Date(Date.now() + BOOKING_ACCESS_MINUTES * 60_000);
    return { token: this.jwt.sign(claims, { secret: this.env.JWT_ACCESS_SECRET, expiresIn: `${BOOKING_ACCESS_MINUTES}m` }), expiresAt };
  }

  verify(token: string): Principal | null {
    try {
      const c = this.jwt.verify<Claims>(token, { secret: this.env.JWT_ACCESS_SECRET });
      switch (c.typ) {
        case 'access': return { kind: 'user', userId: c.sub, role: c.role, phone: c.phone };
        case 'guest': return { kind: 'guest', phone: c.phone, sessionId: c.sub };
        case 'booking': return { kind: 'booking', bookingId: c.sub, phone: c.phone };
        default: return null;
      }
    } catch {
      return null;
    }
  }

  // ---- refresh (회전 + family 재사용 탐지) ----
  private hash(t: string) {
    return createHash('sha256').update(t).digest('hex');
  }
  private refreshTtlMs() {
    const m = /^(\d+)([dhm])$/.exec(this.env.JWT_REFRESH_TTL);
    if (!m) return 14 * 86_400_000;
    const n = Number(m[1]);
    return m[2] === 'd' ? n * 86_400_000 : m[2] === 'h' ? n * 3_600_000 : n * 60_000;
  }

  async issueRefresh(userId: string, deviceLabel?: string, familyId?: string) {
    const raw = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + this.refreshTtlMs());
    const row = await this.prisma.refreshToken.create({
      data: { userId, tokenHash: this.hash(raw), familyId: familyId ?? randomUUID(), expiresAt, deviceLabel },
    });
    return { raw, expiresAt, id: row.id, familyId: row.familyId };
  }

  async rotateRefresh(raw: string) {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.hash(raw) }, include: { user: true } });
    if (!row) throw new DomainError('FORBIDDEN', '다시 로그인해 주세요');
    if (row.revokedAt || row.replacedById) {
      // 재사용 탐지 → family 전체 폐기
      await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new DomainError('FORBIDDEN', '보안을 위해 다시 로그인해 주세요');
    }
    if (row.expiresAt < new Date() || row.user.deletedAt) throw new DomainError('FORBIDDEN', '다시 로그인해 주세요');
    const next = await this.issueRefresh(row.userId, row.deviceLabel ?? undefined, row.familyId);
    await this.prisma.refreshToken.update({ where: { id: row.id }, data: { replacedById: next.id, revokedAt: new Date() } });
    return { user: row.user, refresh: next };
  }

  async revokeRefresh(raw: string) {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.hash(raw) } });
    if (row) await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
