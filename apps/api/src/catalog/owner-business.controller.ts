import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { z } from 'zod';
import { businessCreateSchema, businessSettingsSchema, businessUpdateSchema, claimBusinessSchema, memberSchema, policySchema, type BusinessCreate, type BusinessSettings, type PolicyInput } from '@multtae/shared';
import { Auth } from '../auth/auth.guard';
import { BusinessMember } from '../auth/business-member.guard';
import { CurrentMember, CurrentPrincipal } from '../auth/decorators';
import type { MemberContext, Principal } from '../auth/principal';
import { BusinessService } from './business.service';
import { forbidden } from '../common/errors/domain.error';

@Auth('user')
@Controller('owner')
export class OwnerBusinessController {
  constructor(private readonly biz: BusinessService) {}

  @Post('businesses')
  create(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(businessCreateSchema)) body: BusinessCreate) {
    return this.biz.create((p as any).userId, body);
  }

  @Get('businesses/:businessId')
  @BusinessMember('STAFF')
  get(@CurrentMember() m: MemberContext) {
    return this.biz.get(m.businessId);
  }

  @Patch('businesses/:businessId')
  @BusinessMember('MANAGER')
  update(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(businessUpdateSchema)) body: z.infer<typeof businessUpdateSchema>) {
    return this.biz.update(m, body);
  }

  @Post('businesses/:businessId/submit-review')
  @BusinessMember('OWNER')
  submit(@CurrentMember() m: MemberContext) {
    return this.biz.submitReview(m);
  }

  /** 대리 등록 인수: 소속이 아니어도 OTP(업체 전화)로 가능 */
  @Post('businesses/:businessId/claim')
  claim(@CurrentPrincipal() p: Principal, @Param('businessId') businessId: string, @Body(new ZodValidationPipe(claimBusinessSchema)) body: z.infer<typeof claimBusinessSchema>) {
    return this.biz.claim(businessId, (p as any).userId, body.challengeId, body.code);
  }

  // ---- settings (X-Business-Id) ----
  @Get('settings')
  @BusinessMember('STAFF')
  settings(@CurrentMember() m: MemberContext) {
    return this.biz.getSettings(m.businessId);
  }
  @Patch('settings')
  @BusinessMember('MANAGER')
  patchSettings(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(businessSettingsSchema)) body: BusinessSettings) {
    return this.biz.updateSettings(m, body);
  }

  // ---- members ----
  @Get('members')
  @BusinessMember('STAFF')
  members(@CurrentMember() m: MemberContext) {
    return this.biz.listMembers(m.businessId);
  }
  @Post('members')
  @BusinessMember('OWNER')
  addMember(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(memberSchema)) body: z.infer<typeof memberSchema>) {
    return this.biz.addMember(m, body.phone, body.role);
  }
  @Delete('members/:id')
  @BusinessMember('OWNER')
  @HttpCode(204)
  async removeMember(@CurrentMember() m: MemberContext, @Param('id') id: string) {
    await this.biz.removeMember(m, id);
  }

  // ---- policies ----
  @Get('policies')
  @BusinessMember('STAFF')
  policies(@CurrentMember() m: MemberContext) {
    return this.biz.listPolicies(m.businessId);
  }
  @Post('policies')
  @BusinessMember('MANAGER')
  createPolicy(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(policySchema)) body: PolicyInput) {
    return this.biz.createPolicy(m, body);
  }
  @Patch('policies/:id')
  @BusinessMember('MANAGER')
  updatePolicy(@CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(policySchema.partial())) body: Partial<PolicyInput>) {
    return this.biz.updatePolicy(m, id, body);
  }
  @Delete('policies/:id')
  @BusinessMember('MANAGER')
  @HttpCode(204)
  async deletePolicy(@CurrentMember() m: MemberContext, @Param('id') id: string) {
    await this.biz.deletePolicy(m, id);
  }
}

/** 운영자 심사 (1단계는 CLI가 기본, ADMIN API는 동일 서비스 호출) */
@Auth('user')
@Controller('admin')
export class AdminBusinessController {
  constructor(private readonly biz: BusinessService) {}

  @Get('businesses')
  list(@CurrentPrincipal() p: Principal, @Query('status') status?: string) {
    assertAdmin(p);
    return this.biz.listForReview((status as any) ?? 'UNDER_REVIEW');
  }
  @Post('businesses/:id/approve')
  approve(@CurrentPrincipal() p: Principal, @Param('id') id: string) {
    assertAdmin(p);
    return this.biz.review(id, 'APPROVE', (p as any).userId);
  }
  @Post('businesses/:id/reject')
  reject(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body() body: { reason?: string }) {
    assertAdmin(p);
    return this.biz.review(id, 'REJECT', (p as any).userId, body?.reason);
  }
}

function assertAdmin(p: Principal) {
  if (p.kind !== 'user' || p.role !== 'ADMIN') throw forbidden('운영자 권한이 필요해요');
}
