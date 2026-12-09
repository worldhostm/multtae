import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { BusinessRole } from '@multtae/shared';
import { PrismaService } from '../prisma/prisma.service';
import { DomainError, forbidden } from '../common/errors/domain.error';
import type { AuthedRequest } from './auth.guard';
import { ROLE_RANK, type MemberContext } from './principal';

export const MIN_ROLE = 'business:minRole';
/** 업체 소속 필수. 최소 역할 지정 (기본 STAFF). X-Business-Id 헤더 또는 :businessId 경로. */
export const BusinessMember = (minRole: BusinessRole = 'STAFF') => SetMetadata(MIN_ROLE, minRole);

export type MemberRequest = AuthedRequest & { member?: MemberContext };

@Injectable()
export class BusinessMemberGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const minRole = this.reflector.getAllAndOverride<BusinessRole | undefined>(MIN_ROLE, [ctx.getHandler(), ctx.getClass()]);
    if (!minRole) return true;
    const req = ctx.switchToHttp().getRequest<MemberRequest>();
    const p = req.principal;
    if (!p || p.kind !== 'user') throw forbidden('사장님 계정으로 로그인해 주세요');
    const businessId = (req.params as any)?.businessId ?? req.header('x-business-id');
    if (!businessId || !/^[0-9a-f-]{36}$/i.test(businessId)) throw new DomainError('VALIDATION', 'X-Business-Id 헤더가 필요해요');
    // 7.3: 헤더는 선택 값일 뿐 권한 증명이 아니다 → 매번 검증
    const m = await this.prisma.businessMember.findUnique({ where: { businessId_userId: { businessId, userId: p.userId } } });
    if (!m) throw forbidden('이 업체에 소속되어 있지 않아요');
    if (ROLE_RANK[m.role] < ROLE_RANK[minRole]) throw forbidden(`${minRole} 이상 권한이 필요해요`);
    req.member = { businessId, role: m.role, userId: p.userId };
    return true;
  }
}
