import { Injectable } from '@nestjs/common';
import type { BusinessCreate, BusinessSettings, PolicyInput } from '@multtae/shared';
import { validateRules } from '@multtae/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService, isUniqueViolation } from '../prisma/prisma.service';
import { DomainError, forbidden, notFound } from '../common/errors/domain.error';
import { OtpService } from '../auth/otp.service';
import type { MemberContext } from '../auth/principal';

@Injectable()
export class BusinessService {
  constructor(private readonly prisma: PrismaService, private readonly otp: OtpService) {}

  /** B-01: 신청자가 OWNER가 된다. 영업 담당 대리 등록도 같은 경로(이후 claim으로 이전). */
  async create(userId: string, input: BusinessCreate) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const b = await tx.business.create({
          data: {
            name: input.name, slug: input.slug, types: input.types, phone: input.phone,
            portName: input.portName, address: input.address, lat: input.lat, lng: input.lng,
            meetingPoint: input.meetingPoint as Prisma.InputJsonValue | undefined,
            bizRegNo: input.bizRegNo, bizRegImageKey: input.bizRegImageKey, description: input.description,
            members: { create: { userId, role: 'OWNER' } },
          },
        });
        const policy = await tx.cancellationPolicy.create({
          data: {
            businessId: b.id, name: '기본 환불 규정', isDefault: true,
            rules: [{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 70 }, { days_before: 1, refund_pct: 30 }, { days_before: 0, refund_pct: 0 }],
          },
        });
        await tx.auditLog.create({ data: { actorId: userId, actorType: 'OWNER', businessId: b.id, targetType: 'business', targetId: b.id, action: 'BUSINESS_CREATE' } });
        return tx.business.update({ where: { id: b.id }, data: { defaultPolicyId: policy.id } });
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new DomainError('VALIDATION', '이미 사용 중인 미니홈 주소(slug)예요', { field: 'slug' });
      throw e;
    }
  }

  async get(businessId: string) {
    const b = await this.prisma.business.findUnique({ where: { id: businessId }, include: { policies: true, vessels: true, members: { include: { user: { select: { id: true, name: true, phone: true } } } } } });
    if (!b) throw notFound('업체');
    return b;
  }

  async update(m: MemberContext, input: Partial<BusinessCreate> & { expectedVersion?: number }) {
    const { expectedVersion, ...data } = input;
    const r = await this.prisma.business.updateMany({
      where: { id: m.businessId, ...(expectedVersion ? { version: expectedVersion } : {}) },
      data: { ...stripUndefined({ ...data, meetingPoint: data.meetingPoint as any }), version: { increment: 1 } },
    });
    if (r.count === 0) throw new DomainError('VERSION_CONFLICT', '다른 곳에서 먼저 수정되었어요. 새로 고친 뒤 다시 시도해 주세요');
    return this.get(m.businessId);
  }

  async submitReview(m: MemberContext) {
    const b = await this.get(m.businessId);
    if (b.status !== 'DRAFT') throw new DomainError('INVALID_TRANSITION', '이미 심사 요청되었거나 승인된 업체예요');
    if (!b.bizRegNo) throw new DomainError('VALIDATION', '사업자등록번호를 입력해 주세요');
    if (b.vessels.length === 0) throw new DomainError('VALIDATION', '선박을 1대 이상 등록해 주세요');
    await this.prisma.$transaction([
      this.prisma.business.update({ where: { id: b.id }, data: { status: 'UNDER_REVIEW', submittedAt: new Date() } }),
      this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: 'OWNER', businessId: b.id, targetType: 'business', targetId: b.id, action: 'BUSINESS_SUBMIT_REVIEW' } }),
    ]);
    return { status: 'UNDER_REVIEW' };
  }

  /** 운영자 심사 승인/반려. CLI와 ADMIN API가 같은 함수를 쓴다. */
  async review(businessId: string, decision: 'APPROVE' | 'REJECT', actorId: string | null, reason?: string) {
    const b = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!b) throw notFound('업체');
    if (b.status !== 'UNDER_REVIEW') throw new DomainError('INVALID_TRANSITION', `심사 대기 상태가 아니에요 (${b.status})`);
    await this.prisma.$transaction([
      this.prisma.business.update({ where: { id: businessId }, data: decision === 'APPROVE' ? { status: 'ACTIVE', approvedAt: new Date() } : { status: 'DRAFT' } }),
      this.prisma.auditLog.create({ data: { actorId, actorType: 'ADMIN', businessId, targetType: 'business', targetId: businessId, action: decision === 'APPROVE' ? 'BUSINESS_APPROVE' : 'BUSINESS_REJECT', reason } }),
    ]);
    return { status: decision === 'APPROVE' ? 'ACTIVE' : 'DRAFT' };
  }

  async listForReview(status: 'UNDER_REVIEW' | 'ACTIVE' | 'DRAFT' | 'SUSPENDED' = 'UNDER_REVIEW') {
    return this.prisma.business.findMany({ where: { status }, orderBy: { submittedAt: 'asc' }, select: { id: true, name: true, slug: true, phone: true, bizRegNo: true, submittedAt: true, status: true } });
  }

  /** 대리 등록 → 사장님이 업체 전화번호 OTP(CLAIM_BUSINESS)로 소유권을 넘겨받는다 */
  async claim(businessId: string, userId: string, challengeId: string, code: string) {
    const b = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!b) throw notFound('업체');
    const { phone } = await this.otp.verify(challengeId, code, 'CLAIM_BUSINESS');
    if (phone !== b.phone) throw forbidden('업체에 등록된 전화번호로 인증해 주세요');
    await this.prisma.$transaction(async (tx) => {
      await tx.businessMember.updateMany({ where: { businessId, role: 'OWNER', NOT: { userId } }, data: { role: 'MANAGER' } });
      await tx.businessMember.upsert({ where: { businessId_userId: { businessId, userId } }, create: { businessId, userId, role: 'OWNER' }, update: { role: 'OWNER' } });
      await tx.auditLog.create({ data: { actorId: userId, actorType: 'OWNER', businessId, targetType: 'business', targetId: businessId, action: 'BUSINESS_CLAIM' } });
    });
    return { role: 'OWNER' };
  }

  // ---- settings ----
  async getSettings(businessId: string) {
    const b = await this.prisma.business.findUnique({ where: { id: businessId }, select: { confirmMode: true, depositMode: true, depositRate: true, approvalTimeoutMin: true, notifyQuietHours: true, defaultPolicyId: true, version: true } });
    if (!b) throw notFound('업체');
    return b;
  }
  async updateSettings(m: MemberContext, s: BusinessSettings) {
    if (s.defaultPolicyId) {
      const p = await this.prisma.cancellationPolicy.findFirst({ where: { id: s.defaultPolicyId, businessId: m.businessId } });
      if (!p) throw notFound('환불 규정');
    }
    await this.prisma.$transaction([
      this.prisma.business.update({ where: { id: m.businessId }, data: { ...stripUndefined({ ...s, notifyQuietHours: s.notifyQuietHours as any }), version: { increment: 1 } } }),
      this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'business', targetId: m.businessId, action: 'SETTINGS_UPDATE', meta: s as any } }),
    ]);
    return this.getSettings(m.businessId);
  }

  // ---- members (OWNER only) ----
  async listMembers(businessId: string) {
    return this.prisma.businessMember.findMany({ where: { businessId }, include: { user: { select: { id: true, name: true, phone: true } } } });
  }
  async addMember(m: MemberContext, phone: string, role: 'MANAGER' | 'STAFF') {
    const user = await this.prisma.user.upsert({ where: { phone }, create: { phone }, update: {} });
    const row = await this.prisma.businessMember.upsert({ where: { businessId_userId: { businessId: m.businessId, userId: user.id } }, create: { businessId: m.businessId, userId: user.id, role }, update: { role } });
    await this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: 'OWNER', businessId: m.businessId, targetType: 'member', targetId: row.id, action: 'MEMBER_UPSERT', meta: { role } } });
    return row;
  }
  async removeMember(m: MemberContext, memberId: string) {
    const row = await this.prisma.businessMember.findFirst({ where: { id: memberId, businessId: m.businessId } });
    if (!row) throw notFound('직원');
    if (row.role === 'OWNER') throw forbidden('소유자는 삭제할 수 없어요');
    await this.prisma.$transaction([
      this.prisma.businessMember.delete({ where: { id: memberId } }),
      this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: 'OWNER', businessId: m.businessId, targetType: 'member', targetId: memberId, action: 'MEMBER_REMOVE' } }),
    ]);
  }

  // ---- policies ----
  async listPolicies(businessId: string) {
    return this.prisma.cancellationPolicy.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' } });
  }
  async createPolicy(m: MemberContext, p: PolicyInput) {
    if (!validateRules(p.rules)) throw new DomainError('INVALID_POLICY');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.cancellationPolicy.create({ data: { businessId: m.businessId, name: p.name, rules: p.rules, isDefault: !!p.isDefault } });
      if (p.isDefault) await tx.business.update({ where: { id: m.businessId }, data: { defaultPolicyId: row.id } });
      return row;
    });
  }
  async updatePolicy(m: MemberContext, id: string, p: Partial<PolicyInput>) {
    const row = await this.prisma.cancellationPolicy.findFirst({ where: { id, businessId: m.businessId } });
    if (!row) throw notFound('환불 규정');
    if (p.rules && !validateRules(p.rules)) throw new DomainError('INVALID_POLICY');
    // 기존 예약은 스냅샷을 쓰므로 영향 없음. version 증가로 새 예약만 새 규칙 적용.
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cancellationPolicy.update({ where: { id }, data: { ...stripUndefined({ name: p.name, rules: p.rules as any, isDefault: p.isDefault }), version: { increment: 1 } } });
      if (p.isDefault) await tx.business.update({ where: { id: m.businessId }, data: { defaultPolicyId: id } });
      return updated;
    });
  }
  async deletePolicy(m: MemberContext, id: string) {
    const used = await this.prisma.product.count({ where: { businessId: m.businessId, policyId: id } });
    const b = await this.prisma.business.findUnique({ where: { id: m.businessId }, select: { defaultPolicyId: true } });
    if (used > 0 || b?.defaultPolicyId === id) throw new DomainError('VALIDATION', '사용 중인 환불 규정은 삭제할 수 없어요');
    await this.prisma.cancellationPolicy.deleteMany({ where: { id, businessId: m.businessId } });
  }
}

export function stripUndefined<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
