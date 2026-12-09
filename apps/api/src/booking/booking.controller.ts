import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';
import { bookingDetailsSchema, cancelBookingSchema, holdSchema, type BookingDetailsInput, type CancelBookingInput, type HoldInput } from '@multtae/shared';
import { Auth } from '../auth/auth.guard';
import { CurrentPrincipal } from '../auth/decorators';
import { principalScope, type Principal } from '../auth/principal';
import { IdempotencyKey } from '../common/http/idempotency-key.decorator';
import { RequestId } from '../common/http/request-id.decorator';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { TokenService } from '../auth/token.service';
import { BookingService } from './booking.service';
import { bookingView } from './core/booking-view';

@Auth('user', 'guest', 'booking')
@Controller('bookings')
export class BookingController {
  constructor(private readonly bookings: BookingService, private readonly idem: IdempotencyService, private readonly tokens: TokenService) {}

  /** HELD 예약 + holdExpiresAt. 게스트에게는 bookingId 한정 15분 토큰도 발급 (11.1) */
  @Post('hold')
  async hold(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(holdSchema)) body: HoldInput, @IdempotencyKey() key: string, @RequestId() requestId: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.idem.run({ principalScope: principalScope(p), route: 'POST /bookings/hold', key }, body, async () => {
      const b = await this.bookings.hold(p, body, requestId);
      const token = p.kind === 'guest' ? this.tokens.signBookingAccess(b.id, p.phone) : null;
      return { ...bookingView(b), bookingToken: token?.token, bookingTokenExpiresAt: token?.expiresAt };
    });
    res.status(r.statusCode);
    return r.body;
  }

  @Patch(':id/details')
  details(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(bookingDetailsSchema)) body: BookingDetailsInput) {
    return this.bookings.submitDetails(p, id, body);
  }

  @Get()
  list(@CurrentPrincipal() p: Principal, @Query('status') status?: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.bookings.listMine(p, status, Math.min(Number(limit) || 20, 100), cursor);
  }

  @Get(':id')
  get(@CurrentPrincipal() p: Principal, @Param('id') id: string) {
    return this.bookings.get(p, id);
  }

  @Get(':id/refund-preview')
  preview(@CurrentPrincipal() p: Principal, @Param('id') id: string) {
    return this.bookings.refundPreview(p, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(cancelBookingSchema)) body: CancelBookingInput, @IdempotencyKey() key: string) {
    const r = await this.idem.run({ principalScope: principalScope(p), route: `POST /bookings/${id}/cancel`, key }, body, () => this.bookings.cancel(p, id, body), 200);
    return r.body;
  }
}
