import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';
import { paymentConfirmSchema, type PaymentConfirmInput } from '@multtae/shared';
import { Auth, Public } from '../auth/auth.guard';
import { CurrentPrincipal } from '../auth/decorators';
import { principalScope, type Principal } from '../auth/principal';
import { IdempotencyKey } from '../common/http/idempotency-key.decorator';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { assertBookingAccess } from '../booking/core/access';
import { bookingView } from '../booking/core/booking-view';
import { notFound } from '../common/errors/domain.error';
import { PaymentService, type ConfirmOutcome } from './payment.service';
import { PaymentLinkService } from './payment-link.service';

@Controller()
export class PaymentController {
  constructor(private readonly payments: PaymentService, private readonly links: PaymentLinkService, private readonly prisma: PrismaService, private readonly idem: IdempotencyService) {}

  @Auth('user', 'guest', 'booking')
  @Post('bookings/:id/payments/prepare')
  @HttpCode(200)
  async prepare(@CurrentPrincipal() p: Principal, @Param('id') id: string) {
    await this.assertAccess(p, id);
    return this.payments.prepare(id, 'WEB');
  }

  @Auth('user', 'guest', 'booking')
  @Post('bookings/:id/payments/confirm')
  async confirm(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(paymentConfirmSchema)) body: PaymentConfirmInput, @IdempotencyKey() key: string, @Res({ passthrough: true }) res: Response) {
    await this.assertAccess(p, id);
    const r = await this.idem.run({ principalScope: principalScope(p), route: `POST /bookings/${id}/payments/confirm`, key }, body, async () => toResponse(await this.payments.confirm(id, body, 'WEB')), 200);
    res.status(r.body.status === 'PROCESSING' ? 202 : 200);
    return r.body;
  }

  // ---- 전화 예약 결제 링크 (6.7) ----
  @Public()
  @Get('pay/:token')
  linkInfo(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Referrer-Policy', 'no-referrer');
    return this.payments.getLinkBooking(token);
  }

  @Public()
  @Post('pay/:token/prepare')
  @HttpCode(200)
  async linkPrepare(@Param('token') token: string) {
    const link = await this.links.resolve(token);
    return this.payments.prepare(link.bookingId, 'LINK');
  }

  @Public()
  @Post('pay/:token/confirm')
  async linkConfirm(@Param('token') token: string, @Body(new ZodValidationPipe(paymentConfirmSchema)) body: PaymentConfirmInput, @IdempotencyKey() key: string, @Res({ passthrough: true }) res: Response) {
    const link = await this.links.resolve(token);
    const r = await this.idem.run({ principalScope: `paylink:${link.id}`, route: 'POST /pay/confirm', key }, body, async () => toResponse(await this.payments.confirm(link.bookingId, body, 'LINK')), 200);
    res.status(r.body.status === 'PROCESSING' ? 202 : 200);
    return r.body;
  }

  // ---- 웹훅 ----
  @Public()
  @Post('webhooks/toss')
  @HttpCode(200)
  webhook(@Req() req: Request & { rawBody?: Buffer }, @Headers() headers: Record<string, string>) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    return this.payments.receiveWebhook(raw, headers);
  }

  private async assertAccess(p: Principal, bookingId: string) {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, select: { id: true, userId: true, guestPhone: true } });
    if (!b) throw notFound('예약');
    assertBookingAccess(p, b);
  }
}

export function toResponse(o: ConfirmOutcome) {
  const base = { status: o.status, booking: bookingView(o.booking) };
  if (o.status === 'PROCESSING') return { ...base, attemptId: o.attemptId, message: '결제 결과를 확인하고 있어요. 잠시만 기다려 주세요' };
  if (o.status === 'FAILED') return { ...base, code: o.code, message: o.message };
  return base;
}
