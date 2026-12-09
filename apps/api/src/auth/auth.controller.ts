import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';
import { phoneRequestSchema, phoneVerifySchema, pushSubscriptionSchema, updateMeSchema, type PhoneRequest, type PhoneVerify } from '@multtae/shared';
import { z } from 'zod';
import { AuthService, publicUser } from './auth.service';
import { OtpService } from './otp.service';
import { Auth, Public } from './auth.guard';
import { ClientIp, CurrentPrincipal } from './decorators';
import type { Principal } from './principal';
import { PrismaService } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';

export const REFRESH_COOKIE = 'mt_refresh';

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly otp: OtpService, private readonly prisma: PrismaService) {}

  @Public()
  @Post('auth/phone/request')
  request(@Body(new ZodValidationPipe(phoneRequestSchema)) body: PhoneRequest, @ClientIp() ip?: string) {
    return this.otp.request(body.phone, body.purpose, ip);
  }

  @Public()
  @Post('auth/phone/verify')
  @HttpCode(200)
  async verify(@Body(new ZodValidationPipe(phoneVerifySchema)) body: PhoneVerify, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.verify(body, req.header('user-agent')?.slice(0, 120));
    if (result.kind === 'user') {
      res.cookie(REFRESH_COOKIE, result.refresh.raw, this.auth.cookieOptions(result.refresh.expiresAt));
      return { kind: 'user', accessToken: result.accessToken, user: result.user };
    }
    return result;
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.assertOrigin(req);
    const raw = readCookie(req, REFRESH_COOKIE);
    if (!raw) throw new DomainError('FORBIDDEN', '다시 로그인해 주세요');
    const r = await this.auth.refresh(raw);
    res.cookie(REFRESH_COOKIE, r.refresh.raw, this.auth.cookieOptions(r.refresh.expiresAt));
    return { accessToken: r.accessToken, user: r.user };
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.assertOrigin(req);
    await this.auth.logout(readCookie(req, REFRESH_COOKIE));
    res.clearCookie(REFRESH_COOKIE, { ...this.auth.cookieOptions(new Date(0)), expires: undefined });
  }

  @Auth('user')
  @Get('me')
  async me(@CurrentPrincipal() p: Principal) {
    const u = await this.prisma.user.findUnique({ where: { id: (p as any).userId }, include: { memberships: { include: { business: { select: { id: true, name: true, slug: true, status: true } } } } } });
    if (!u) throw notFound('사용자');
    return { ...publicUser(u), memberships: u.memberships.map((m) => ({ role: m.role, business: m.business })) };
  }

  @Auth('user')
  @Patch('me')
  async patchMe(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(updateMeSchema)) body: z.infer<typeof updateMeSchema>) {
    const userId = (p as any).userId as string;
    const u = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.fontScale !== undefined ? { fontScale: body.fontScale } : {}),
          ...(body.marketingOptIn !== undefined ? { marketingOptInAt: body.marketingOptIn ? new Date() : null } : {}),
        },
      });
      if (body.marketingOptIn !== undefined) {
        // 11.2: 동의·철회 이력
        if (body.marketingOptIn) await tx.consentRecord.create({ data: { userId, purpose: 'MARKETING', documentVersion: 'v1' } });
        else await tx.consentRecord.updateMany({ where: { userId, purpose: 'MARKETING', withdrawnAt: null }, data: { withdrawnAt: new Date() } });
      }
      return updated;
    });
    return publicUser(u);
  }

  @Auth('user')
  @Post('me/push-subscriptions')
  async subscribe(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(pushSubscriptionSchema)) body: z.infer<typeof pushSubscriptionSchema>) {
    const userId = (p as any).userId as string;
    const row = await this.prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: { userId, endpoint: body.endpoint, keys: body.keys, lastSeenAt: new Date() },
      update: { userId, keys: body.keys, lastSeenAt: new Date() },
    });
    return { id: row.id };
  }

  @Auth('user')
  @Delete('me/push-subscriptions/:id')
  @HttpCode(204)
  async unsubscribe(@CurrentPrincipal() p: Principal, @Param('id') id: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { id, userId: (p as any).userId } });
  }

  /** 11.1: 쿠키 변경 엔드포인트는 Origin 검증 */
  private assertOrigin(req: Request) {
    const origin = req.header('origin');
    if (!origin) return; // 비브라우저 클라이언트(테스트)
    if (!this.auth.allowedOrigins().includes(origin)) throw new DomainError('FORBIDDEN', '허용되지 않은 출처예요');
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}
