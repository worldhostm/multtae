import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';
import { z } from 'zod';
import { decisionSchema, manifestCheckSchema, ownerBookingPatchSchema, ownerCancelSchema, quickBookingSchema, rejectSchema, type DecisionInput, type ManifestCheckInput, type QuickBookingInput } from '@multtae/shared';
import { Auth } from '../auth/auth.guard';
import { BusinessMember } from '../auth/business-member.guard';
import { CurrentMember, CurrentPrincipal } from '../auth/decorators';
import { principalScope, type MemberContext, type Principal } from '../auth/principal';
import { IdempotencyKey } from '../common/http/idempotency-key.decorator';
import { RequestId } from '../common/http/request-id.decorator';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { OwnerBookingService } from './owner-booking.service';
import { DecisionService } from './decision.service';
import { NotificationService } from '../notification/notification.service';

@Auth('user')
@BusinessMember('STAFF')
@Controller('owner')
export class OwnerBookingController {
  constructor(private readonly svc: OwnerBookingService, private readonly decisions: DecisionService, private readonly idem: IdempotencyService, private readonly notificationSvc: NotificationService) {}

  private scope(p: Principal, m: MemberContext, route: string, key: string) {
    return { principalScope: principalScope(p, m), route, key };
  }

  @Get('today') today(@CurrentMember() m: MemberContext) { return this.svc.today(m); }
  @Get('notifications') notifications(@CurrentMember() m: MemberContext) { return this.notificationSvc.listForBusiness(m.businessId); }

  @Get('bookings')
  list(@CurrentMember() m: MemberContext, @Query() q: Record<string, string>) {
    return this.svc.list(m, { status: q.status, from: q.from, to: q.to, q: q.q, limit: Number(q.limit) || 20, cursor: q.cursor });
  }
  @Get('bookings/:id') get(@CurrentMember() m: MemberContext, @Param('id') id: string) { return this.svc.get(m, id); }

  @Post('bookings/quick')
  async quick(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(quickBookingSchema)) body: QuickBookingInput, @IdempotencyKey() key: string, @RequestId() rid: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.idem.run(this.scope(p, m, 'POST /owner/bookings/quick', key), body, () => this.svc.quick(m, body, rid));
    res.status(r.statusCode);
    return r.body;
  }

  @Post('bookings/:id/approve') @HttpCode(200)
  async approve(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @IdempotencyKey() key: string) {
    return (await this.idem.run(this.scope(p, m, `POST /owner/bookings/${id}/approve`, key), {}, () => this.svc.approve(m, id), 200)).body;
  }
  @Post('bookings/:id/reject') @HttpCode(200)
  async reject(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(rejectSchema)) body: z.infer<typeof rejectSchema>, @IdempotencyKey() key: string) {
    return (await this.idem.run(this.scope(p, m, `POST /owner/bookings/${id}/reject`, key), body, () => this.svc.reject(m, id, body.reasonCode, body.note), 200)).body;
  }
  @Post('bookings/:id/cancel') @HttpCode(200)
  async cancel(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(ownerCancelSchema)) body: z.infer<typeof ownerCancelSchema>, @IdempotencyKey() key: string) {
    return (await this.idem.run(this.scope(p, m, `POST /owner/bookings/${id}/cancel`, key), body, () => this.svc.cancel(m, id, body.note), 200)).body;
  }
  @Post('bookings/:id/no-show') @HttpCode(200)
  async noShow(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @IdempotencyKey() key: string) {
    return (await this.idem.run(this.scope(p, m, `POST /owner/bookings/${id}/no-show`, key), {}, () => this.svc.noShow(m, id), 200)).body;
  }
  @Post('bookings/:id/complete') @HttpCode(200)
  async complete(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @IdempotencyKey() key: string) {
    return (await this.idem.run(this.scope(p, m, `POST /owner/bookings/${id}/complete`, key), {}, () => this.svc.complete(m, id), 200)).body;
  }
  @Patch('bookings/:id')
  patch(@CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(ownerBookingPatchSchema)) body: z.infer<typeof ownerBookingPatchSchema>) {
    return this.svc.patch(m, id, body);
  }

  // ---- B-07 출항 결정 ----
  @Get('schedules/:id/decision-preview') preview(@CurrentMember() m: MemberContext, @Param('id') id: string) { return this.decisions.preview(m, id); }
  @Post('schedules/:id/decision')
  @HttpCode(202)
  async decide(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(decisionSchema)) body: DecisionInput, @IdempotencyKey() key: string, @RequestId() rid: string) {
    return (await this.idem.run(this.scope(p, m, `POST /owner/schedules/${id}/decision`, key), body, () => this.decisions.execute(m, id, body, rid), 202)).body;
  }
  @Get('schedules/:id/decision-result') result(@CurrentMember() m: MemberContext, @Param('id') id: string, @Query('operationId') op?: string) { return this.decisions.result(m, id, op); }

  // ---- B-08 명부 ----
  @Get('schedules/:id/manifest') manifest(@CurrentMember() m: MemberContext, @Param('id') id: string) { return this.svc.manifest(m, id); }
  @Patch('schedules/:id/manifest/check')
  async check(@CurrentPrincipal() p: Principal, @CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(manifestCheckSchema)) body: ManifestCheckInput) {
    return (await this.idem.run(this.scope(p, m, `PATCH /owner/schedules/${id}/manifest/check`, body.operationId), body, () => this.svc.check(m, id, body), 200)).body;
  }
}
