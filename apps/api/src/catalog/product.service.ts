import { Injectable } from '@nestjs/common';
import { dateStringToEpochDay, kstDateTime, toKstDateString, type BulkScheduleInput, type ProductInput, type RecurrenceInput, type VesselInput } from '@multtae/shared';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';
import type { MemberContext } from '../auth/principal';
import { InventoryService } from '../inventory/inventory.service';
import { stripUndefined } from './business.service';

const BOOKING_CLOSE_BEFORE_DEPART_MIN = 60;

@Injectable()
export class ProductService {
  constructor(private readonly prisma: PrismaService, private readonly inventory: InventoryService) {}

  // ---- vessels ----
  listVessels(businessId: string) {
    return this.prisma.vessel.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' } });
  }
  createVessel(m: MemberContext, v: VesselInput) {
    return this.prisma.vessel.create({ data: { businessId: m.businessId, ...v } });
  }
  async updateVessel(m: MemberContext, id: string, v: Partial<VesselInput>) {
    const r = await this.prisma.vessel.updateMany({ where: { id, businessId: m.businessId }, data: stripUndefined(v) });
    if (r.count === 0) throw notFound('선박');
    return this.prisma.vessel.findUnique({ where: { id } });
  }
  async deleteVessel(m: MemberContext, id: string) {
    const used = await this.prisma.product.count({ where: { vesselId: id, businessId: m.businessId } });
    if (used > 0) throw new DomainError('VALIDATION', '상품이 연결된 선박은 삭제할 수 없어요');
    await this.prisma.vessel.deleteMany({ where: { id, businessId: m.businessId } });
  }

  // ---- products ----
  listProducts(businessId: string) {
    return this.prisma.product.findMany({ where: { businessId }, include: { vessel: true, policy: true, recurrences: true }, orderBy: { createdAt: 'asc' } });
  }
  async getProduct(businessId: string, id: string) {
    const p = await this.prisma.product.findFirst({ where: { id, businessId }, include: { vessel: true, policy: true, recurrences: true } });
    if (!p) throw notFound('상품');
    return p;
  }
  async createProduct(m: MemberContext, input: ProductInput) {
    await this.assertRefs(m.businessId, input.vesselId, input.policyId);
    this.assertTimes(input.departTime, input.returnTime);
    return this.prisma.product.create({ data: { businessId: m.businessId, ...input } });
  }
  async updateProduct(m: MemberContext, id: string, input: Partial<ProductInput> & { expectedVersion?: number }) {
    const { expectedVersion, ...data } = input;
    const existing = await this.getProduct(m.businessId, id);
    await this.assertRefs(m.businessId, data.vesselId, data.policyId);
    this.assertTimes(data.departTime ?? existing.departTime, data.returnTime ?? existing.returnTime);
    const r = await this.prisma.product.updateMany({ where: { id, businessId: m.businessId, ...(expectedVersion ? { version: expectedVersion } : {}) }, data: { ...stripUndefined(data), version: { increment: 1 } } });
    if (r.count === 0) throw new DomainError('VERSION_CONFLICT', '다른 곳에서 먼저 수정되었어요');
    return this.getProduct(m.businessId, id);
  }
  async duplicateProduct(m: MemberContext, id: string) {
    const p = await this.getProduct(m.businessId, id);
    return this.prisma.product.create({
      data: {
        businessId: m.businessId, name: `${p.name} (복사)`, description: p.description, images: p.images, isActive: false, vesselId: p.vesselId,
        species: p.species, departTime: p.departTime, returnTime: p.returnTime, defaultCapacity: p.defaultCapacity, pricePerPerson: p.pricePerPerson, includes: p.includes, policyId: p.policyId,
      },
    });
  }
  async deleteProduct(m: MemberContext, id: string) {
    const active = await this.prisma.booking.count({ where: { businessId: m.businessId, schedule: { productId: id }, status: { in: ['HELD', 'PENDING_PAYMENT', 'PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'] } } });
    if (active > 0) throw new DomainError('VALIDATION', '활성 예약이 있는 상품은 삭제할 수 없어요. 비활성화해 주세요');
    await this.prisma.product.updateMany({ where: { id, businessId: m.businessId }, data: { isActive: false } });
  }

  private async assertRefs(businessId: string, vesselId?: string, policyId?: string) {
    if (vesselId && !(await this.prisma.vessel.findFirst({ where: { id: vesselId, businessId } }))) throw notFound('선박');
    if (policyId && !(await this.prisma.cancellationPolicy.findFirst({ where: { id: policyId, businessId } }))) throw notFound('환불 규정');
  }
  private assertTimes(depart: string, ret: string) {
    if (depart === ret) throw new DomainError('VALIDATION', '출항·입항 시각이 같을 수 없어요');
  }

  // ---- recurrences ----
  listRecurrences(businessId: string, productId: string) {
    return this.prisma.productRecurrence.findMany({ where: { productId, product: { businessId } } });
  }
  async createRecurrence(m: MemberContext, productId: string, r: RecurrenceInput) {
    await this.getProduct(m.businessId, productId);
    if (r.endDate && r.endDate < r.startDate) throw new DomainError('VALIDATION', '종료일이 시작일보다 빨라요');
    return this.prisma.productRecurrence.create({ data: { productId, weekdays: r.weekdays, startDate: new Date(r.startDate), endDate: r.endDate ? new Date(r.endDate) : null, capacityOverride: r.capacityOverride } });
  }
  async deleteRecurrence(m: MemberContext, productId: string, id: string) {
    await this.getProduct(m.businessId, productId);
    await this.prisma.productRecurrence.deleteMany({ where: { id, productId } });
  }

  /**
   * 반복 일정 → fishing_schedules 생성 (5.4): 유니크 키 + skipDuplicates 로 수동 수정·휴항을 덮어쓰지 않는다.
   * 선박 시간 중첩은 vessels 행 잠금 아래 검증한다.
   */
  async generateSchedules(businessId: string | null, daysAhead = 60, productId?: string) {
    const products = await this.prisma.product.findMany({
      where: { ...(businessId ? { businessId } : {}), ...(productId ? { id: productId } : {}), isActive: true, recurrences: { some: {} }, business: { status: 'ACTIVE' } },
      include: { recurrences: true },
    });
    const today = toKstDateString(new Date());
    let created = 0;
    const skipped: { productId: string; date: string; reason: string }[] = [];
    for (const p of products) {
      for (let i = 0; i <= daysAhead; i++) {
        const d = addDays(today, i);
        const kstWeekday = weekdayOf(d);
        const rec = p.recurrences.find((r) => r.weekdays.includes(kstWeekday) && toKstDateString(r.startDate) <= d && (!r.endDate || toKstDateString(r.endDate) >= d));
        if (!rec) continue;
        const res = await this.createSchedule(p, d, rec.capacityOverride ?? p.defaultCapacity, p.pricePerPerson);
        if (res.created) created++;
        else if (res.reason) skipped.push({ productId: p.id, date: d, reason: res.reason });
      }
    }
    return { created, skipped };
  }

  /** 단일 일정 생성 (반복·수동 공용). 중복은 조용히 건너뛰고 선박 중첩은 사유를 돌려준다. */
  async createSchedule(p: { id: string; businessId: string; vesselId: string; departTime: string; returnTime: string }, date: string, capacity: number, pricePerPerson: number) {
    const departAt = kstDateTime(date, p.departTime);
    let returnAt = kstDateTime(date, p.returnTime);
    if (returnAt <= departAt) returnAt = new Date(returnAt.getTime() + 86_400_000);
    const bookingClosesAt = new Date(departAt.getTime() - BOOKING_CLOSE_BEFORE_DEPART_MIN * 60_000);
    return this.prisma.withTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vessels WHERE id = ${p.vesselId}::uuid FOR UPDATE`;
      const exists = await tx.fishingSchedule.findUnique({ where: { productId_date_departAt: { productId: p.id, date: new Date(date), departAt } }, select: { id: true } });
      if (exists) return { created: false as const };
      const overlap = await tx.$queryRaw<{ id: string }[]>`
        SELECT s.id FROM fishing_schedules s JOIN products pr ON pr.id = s.product_id
        WHERE pr.vessel_id = ${p.vesselId}::uuid AND s.status NOT IN ('CANCELLED_WEATHER','CANCELLED_BUSINESS')
          AND tstzrange(s.depart_at, s.return_at, '[)') && tstzrange(${departAt}, ${returnAt}, '[)') LIMIT 1`;
      if (overlap.length > 0) return { created: false as const, reason: 'VESSEL_TIME_OVERLAP' };
      await tx.fishingSchedule.create({ data: { productId: p.id, businessId: p.businessId, date: new Date(date), departAt, returnAt, bookingClosesAt, capacity, pricePerPerson } });
      return { created: true as const };
    });
  }

  /** B-05 달력 */
  async calendar(businessId: string, month: string) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new DomainError('VALIDATION', 'month=YYYY-MM');
    const from = new Date(`${month}-01T00:00:00Z`);
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
    const schedules = await this.prisma.fishingSchedule.findMany({ where: { businessId, date: { gte: from, lt: to } }, include: { product: { select: { id: true, name: true, departTime: true } } }, orderBy: [{ date: 'asc' }, { departAt: 'asc' }] });
    const remaining = await this.inventory.remainingForSchedules(schedules.map((s) => s.id));
    return schedules.map((s) => ({
      id: s.id, productId: s.productId, productName: s.product.name, date: toKstDateString(s.date), departAt: s.departAt, returnAt: s.returnAt, bookingClosesAt: s.bookingClosesAt,
      capacity: s.capacity, reserved: remaining.get(s.id) ?? 0, remaining: Math.max(0, s.capacity - (remaining.get(s.id) ?? 0)), pricePerPerson: s.pricePerPerson, status: s.status, version: s.version,
    }));
  }

  /** 다중 날짜 일괄 변경 (7.1). 활성 예약이 있는 SUSPEND는 출항 결정 흐름으로 보낸다. */
  async bulk(m: MemberContext, input: BulkScheduleInput) {
    const product = await this.getProduct(m.businessId, input.productId);
    const results: { date: string; scheduleId?: string; action: string; ok: boolean; reason?: string; affectedBookings?: number }[] = [];
    for (const date of input.dates) {
      const existing = await this.prisma.fishingSchedule.findFirst({ where: { productId: product.id, date: new Date(date) } });
      if (!existing) {
        if (input.action === 'OPEN') {
          const r = await this.createSchedule(product, date, input.capacity ?? product.defaultCapacity, input.pricePerPerson ?? product.pricePerPerson);
          results.push({ date, action: input.action, ok: r.created, reason: r.reason });
        } else results.push({ date, action: input.action, ok: false, reason: 'NO_SCHEDULE' });
        continue;
      }
      const r = await this.prisma.withTx(async (tx) => this.applyBulkAction(tx, existing.id, input));
      results.push({ date, scheduleId: existing.id, action: input.action, ...r });
    }
    await this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'product', targetId: product.id, action: `SCHEDULES_BULK_${input.action}`, meta: { dates: input.dates, results } as any } });
    return { results };
  }

  private async applyBulkAction(tx: Tx, scheduleId: string, input: BulkScheduleInput) {
    const snap = await this.inventory.lockAndSnapshot(tx, scheduleId);
    const s = snap.schedule;
    const terminal = ['DEPARTURE_CONFIRMED', 'CANCELLED_WEATHER', 'CANCELLED_BUSINESS', 'DONE'].includes(s.status);
    if (terminal) return { ok: false, reason: `SCHEDULE_${s.status}` };
    const activeCount = await tx.booking.count({ where: { scheduleId, status: { in: ['HELD', 'PENDING_PAYMENT', 'PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'] } } });
    switch (input.action) {
      case 'CLOSE':
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { status: 'CLOSED', version: { increment: 1 } } });
        return { ok: true, affectedBookings: activeCount };
      case 'OPEN':
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { status: 'OPEN', version: { increment: 1 } } });
        return { ok: true, affectedBookings: activeCount };
      case 'SUSPEND':
        if (activeCount > 0) return { ok: false, reason: 'HAS_ACTIVE_BOOKINGS_USE_DECISION', affectedBookings: activeCount };
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { status: 'SUSPENDED', version: { increment: 1 } } });
        return { ok: true, affectedBookings: 0 };
      case 'SET_CAPACITY': {
        if (!input.capacity) return { ok: false, reason: 'CAPACITY_REQUIRED' };
        if (input.capacity < snap.reserved) return { ok: false, reason: 'CAPACITY_BELOW_RESERVED', affectedBookings: snap.reserved };
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { capacity: input.capacity, version: { increment: 1 } } });
        return { ok: true, affectedBookings: activeCount };
      }
      case 'SET_PRICE':
        if (input.pricePerPerson === undefined) return { ok: false, reason: 'PRICE_REQUIRED' };
        // 기존 예약은 가격 스냅샷을 쓰므로 영향 없음
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { pricePerPerson: input.pricePerPerson, version: { increment: 1 } } });
        return { ok: true, affectedBookings: 0 };
    }
  }
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' 의 요일 (0=일). 1970-01-01 은 목요일(4) */
export function weekdayOf(date: string): number {
  return (((dateStringToEpochDay(date) + 4) % 7) + 7) % 7;
}
