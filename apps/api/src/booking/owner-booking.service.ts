import { Injectable } from '@nestjs/common';
import { calcPricing, toKstDateString, type ManifestCheckInput, type QuickBookingInput } from '@multtae/shared';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';
import type { MemberContext } from '../auth/principal';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationService } from '../notification/notification.service';
import { RealtimeService } from '../realtime/realtime.service';
import { RefundService } from '../payment/refund.service';
import { PaymentLinkService } from '../payment/payment-link.service';
import { ENV, type Env } from '../config/env';
import { Inject } from '@nestjs/common';
import { BookingTransitionService } from './core/transition.service';
import { nextBookingNo } from './core/booking-no';
import { bookingView } from './core/booking-view';
import { BOOKING_INCLUDE, BookingService } from './booking.service';

@Injectable()
export class OwnerBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly transitions: BookingTransitionService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
    private readonly refunds: RefundService,
    private readonly links: PaymentLinkService,
    private readonly bookings: BookingService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private actor(m: MemberContext) {
    return { type: m.role === 'STAFF' ? ('STAFF' as const) : ('OWNER' as const), id: m.userId };
  }

  /** B-06 전화 예약: 같은 잠금·검증 후 바로 CONFIRMED. 사장님 등록 자체가 승인 (6.1) */
  async quick(m: MemberContext, input: QuickBookingInput, requestId?: string) {
    const result = await this.prisma.withTx(async (tx) => {
      const snap = await this.inventory.lockAndSnapshot(tx, input.scheduleId);
      if (snap.schedule.business_id !== m.businessId) throw notFound('일정');
      if (!['OPEN', 'CLOSED'].includes(snap.schedule.status)) throw new DomainError('SCHEDULE_NOT_OPEN', '이 일정에는 예약을 추가할 수 없어요', { status: snap.schedule.status });
      if (snap.schedule.depart_at <= snap.now) throw new DomainError('SCHEDULE_NOT_OPEN', '이미 출항한 일정이에요');
      this.inventory.assertCapacity(snap, input.partySize, requestId);
      const ctx = await this.bookings.loadSaleContext(tx, snap.schedule.product_id, m.businessId);
      const onsite = input.paymentMethod !== 'LINK';
      const pricing = calcPricing({ pricePerPerson: snap.schedule.price_per_person, partySize: input.partySize, depositMode: ctx.business.depositMode, depositRate: ctx.business.depositRate, onsite });
      const booking = await tx.booking.create({
        data: {
          bookingNo: await nextBookingNo(tx, snap.now), businessId: m.businessId, scheduleId: snap.schedule.id, guestName: input.guestName, guestPhone: input.guestPhone, partySize: input.partySize,
          status: 'CONFIRMED', source: 'PHONE', confirmModeSnapshot: 'INSTANT', pricePerPerson: snap.schedule.price_per_person, amountTotal: pricing.amountTotal, amountDeposit: pricing.amountDeposit,
          amountOnsite: pricing.amountOnsite, paymentMethod: input.paymentMethod, policyId: ctx.policy.id, policyVersion: ctx.policy.version, policySnapshot: { name: ctx.policy.name, rules: ctx.policy.rules } as any,
          requestNote: input.requestNote ?? null, confirmedAt: snap.now, createdByUserId: m.userId,
        },
        include: BOOKING_INCLUDE,
      });
      await tx.bookingPassenger.create({ data: { bookingId: booking.id, name: input.guestName, phone: input.guestPhone, isLeader: true } });
      await this.transitions.recordCreate(tx, booking, this.actor(m), { source: 'PHONE', paymentMethod: input.paymentMethod, requestId });
      let link: { token: string; expiresAt: Date } | null = null;
      if (input.paymentMethod === 'LINK' && pricing.amountDeposit > 0) {
        link = await this.links.issue(tx, booking.id, snap.schedule.booking_closes_at, snap.now);
        const url = `${this.env.WEB_ORIGIN}/pay/${link.token}`;
        await this.notifications.enqueue(tx, {
          type: 'PAYMENT_LINK', bookingId: booking.id, dedupeKey: `paylink:${booking.id}:${link.expiresAt.getTime()}`, target: { phone: input.guestPhone },
          vars: { businessName: ctx.business.name, date: toKstDateString(snap.schedule.date), bookingNo: booking.bookingNo, amount: pricing.amountDeposit, link: url, expiresAt: link.expiresAt.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) },
        });
        await tx.scheduledNotification.createMany({ skipDuplicates: true, data: [{ type: 'LINK_UNPAID', target: { bookingId: booking.id, businessId: m.businessId }, sendAt: new Date(snap.now.getTime() + 24 * 3_600_000), dedupeKey: `link-unpaid:${booking.id}` }] });
      } else {
        await this.notifications.enqueue(tx, { type: 'BOOKING_CONFIRMED', bookingId: booking.id, dedupeKey: `confirmed:${booking.id}`, target: { phone: input.guestPhone, deeplink: `/my/${booking.id}` }, vars: { businessName: ctx.business.name, date: toKstDateString(snap.schedule.date), departTime: ctx.product.departTime, partySize: input.partySize, bookingNo: booking.bookingNo } });
      }
      await this.realtime.bookingChanged(tx, booking, true);
      await this.bookings.emitAvailability(tx, snap.schedule.id, snap.remaining - input.partySize);
      return { booking, link };
    });
    return { ...bookingView(result.booking), paymentLink: result.link ? { expiresAt: result.link.expiresAt } : null };
  }

  async list(m: MemberContext, q: { status?: string; from?: string; to?: string; q?: string; limit?: number; cursor?: string }) {
    const limit = Math.min(q.limit ?? 20, 100);
    const rows = await this.prisma.booking.findMany({
      where: {
        businessId: m.businessId,
        ...(q.status ? { status: { in: q.status.split(',') as any } } : {}),
        ...(q.from || q.to ? { schedule: { date: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } } : {}),
        ...(q.q ? { OR: [{ guestName: { contains: q.q } }, { guestPhone: { contains: q.q.replace(/\D/g, '') } }, { bookingNo: { contains: q.q.toUpperCase() } }] } : {}),
      },
      include: BOOKING_INCLUDE, orderBy: [{ createdAt: 'desc' }], take: limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return { items: rows.slice(0, limit).map((b) => bookingView(b)), nextCursor: rows.length > limit ? rows[limit]!.id : null };
  }

  async get(m: MemberContext, id: string) {
    const b = await this.prisma.booking.findFirst({ where: { id, businessId: m.businessId }, include: { ...BOOKING_INCLUDE, events: { orderBy: { createdAt: 'asc' } } } });
    if (!b) throw notFound('예약');
    return bookingView(b, { includeEvents: true });
  }

  private async lockOwned(tx: Tx, m: MemberContext, id: string) {
    const b0 = await this.transitions.lockBooking(tx, id);
    if (b0.businessId !== m.businessId) throw notFound('예약');
    const snap = await this.inventory.lockAndSnapshot(tx, b0.scheduleId);
    const b = await this.transitions.lockBooking(tx, id);
    return { b, snap };
  }

  async approve(m: MemberContext, id: string) {
    return this.prisma.withTx(async (tx) => {
      const { b, snap } = await this.lockOwned(tx, m, id);
      if (b.status === 'CONFIRMED') return bookingView(b);
      if (b.approvalExpiresAt && b.approvalExpiresAt <= snap.now) throw new DomainError('INVALID_TRANSITION', '승인 기한이 지나 자동 거절된 예약이에요');
      const updated = await this.transitions.apply(tx, b, 'APPROVE', this.actor(m), { data: { confirmedAt: snap.now } });
      await tx.scheduledNotification.updateMany({ where: { dedupeKey: { in: [`approval-reminder:${b.id}`, `approval-timeout:${b.id}`] }, sentAt: null }, data: { cancelledAt: snap.now } });
      const ctx = await this.notifyVars(tx, b);
      await this.notifications.enqueue(tx, { type: 'BOOKING_CONFIRMED', bookingId: b.id, dedupeKey: `confirmed:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: ctx });
      await this.realtime.bookingChanged(tx, updated);
      return bookingView(updated);
    });
  }

  async reject(m: MemberContext, id: string, reasonCode: string, note?: string) {
    return this.prisma.withTx(async (tx) => {
      const { b, snap } = await this.lockOwned(tx, m, id);
      const updated = await this.transitions.apply(tx, b, 'REJECT', this.actor(m), { reason: reasonCode, data: { cancelReason: 'REJECTED', cancelNote: note ?? reasonCode, cancelledAt: snap.now } });
      const bal = await this.refunds.refundableBalance(tx, b.id);
      await this.refunds.register(tx, b, bal.balance, 'REJECTED', m.userId);
      await tx.scheduledNotification.updateMany({ where: { dedupeKey: { in: [`approval-reminder:${b.id}`, `approval-timeout:${b.id}`] }, sentAt: null }, data: { cancelledAt: snap.now } });
      const ctx = await this.notifyVars(tx, b);
      await this.notifications.enqueue(tx, { type: 'BOOKING_REJECTED', bookingId: b.id, dedupeKey: `rejected:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { ...ctx, refundAmount: bal.balance } });
      await this.realtime.bookingChanged(tx, updated);
      await this.bookings.emitAvailability(tx, snap.schedule.id, snap.remaining + b.partySize);
      return bookingView(updated);
    });
  }

  /** 업체 사유 개별 취소: 기수납액 전액 환불 */
  async cancel(m: MemberContext, id: string, note?: string) {
    return this.prisma.withTx(async (tx) => {
      const { b, snap } = await this.lockOwned(tx, m, id);
      if (b.status === 'PAYMENT_PROCESSING') throw new DomainError('PAYMENT_PROCESSING', '결제 확인 중인 예약은 결과 확인 후 취소할 수 있어요', undefined, true);
      const updated = await this.transitions.apply(tx, b, 'BUSINESS_CANCEL', this.actor(m), { reason: 'business cancel', data: { cancelReason: 'BUSINESS', cancelNote: note ?? null, cancelledAt: snap.now } });
      const bal = await this.refunds.refundableBalance(tx, b.id);
      await this.refunds.register(tx, b, bal.balance, 'BUSINESS', m.userId);
      await tx.scheduledNotification.updateMany({ where: { dedupeKey: { in: [`approval-reminder:${b.id}`, `approval-timeout:${b.id}`, `link-unpaid:${b.id}`] }, sentAt: null }, data: { cancelledAt: snap.now } });
      const ctx = await this.notifyVars(tx, b);
      await this.notifications.enqueue(tx, { type: 'BOOKING_REJECTED', bookingId: b.id, dedupeKey: `biz-cancel:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { ...ctx, refundAmount: bal.balance } });
      await this.realtime.bookingChanged(tx, updated);
      await this.bookings.emitAvailability(tx, snap.schedule.id, snap.remaining + (this.occupying(b, snap.now) ? b.partySize : 0));
      return bookingView(updated);
    });
  }

  async noShow(m: MemberContext, id: string) {
    return this.prisma.withTx(async (tx) => {
      const { b, snap } = await this.lockOwned(tx, m, id);
      if (snap.schedule.depart_at > snap.now) throw new DomainError('INVALID_TRANSITION', '출항 이후에 노쇼 처리할 수 있어요');
      const updated = await this.transitions.apply(tx, b, 'NO_SHOW', this.actor(m));
      await this.realtime.bookingChanged(tx, updated);
      return bookingView(updated);
    });
  }

  async complete(m: MemberContext, id: string) {
    return this.prisma.withTx(async (tx) => {
      const { b, snap } = await this.lockOwned(tx, m, id);
      if (snap.schedule.return_at > snap.now) throw new DomainError('INVALID_TRANSITION', '입항 이후에 완료 처리할 수 있어요');
      const updated = await this.transitions.apply(tx, b, 'COMPLETE', this.actor(m));
      return bookingView(updated);
    });
  }

  /** 인원 변경(현재 예약 제외 합계로 재검사)·요청사항·현장 수납 기록. 결제 후 인원 변경은 1단계 미지원 */
  async patch(m: MemberContext, id: string, input: { expectedVersion: number; partySize?: number; requestNote?: string; amountPaidOnsite?: number }) {
    return this.prisma.withTx(async (tx) => {
      const { b, snap } = await this.lockOwned(tx, m, id);
      if (b.version !== input.expectedVersion) throw new DomainError('VERSION_CONFLICT', '예약이 다른 곳에서 변경되었어요', { currentVersion: b.version });
      if (!['CONFIRMED', 'PENDING_APPROVAL', 'DEPARTURE_CONFIRMED'].includes(b.status)) throw new DomainError('INVALID_TRANSITION', '수정할 수 없는 상태예요');
      const data: any = { version: { increment: 1 } };
      if (input.partySize !== undefined && input.partySize !== b.partySize) {
        if (b.amountPaid > 0) throw new DomainError('VALIDATION', '결제가 완료된 예약의 인원은 변경할 수 없어요. 취소 후 새로 예약해 주세요');
        const reservedOthers = await this.inventory.countReserved(tx, b.scheduleId, snap.now, b.id);
        if (snap.schedule.capacity - reservedOthers < input.partySize) throw new DomainError('SEAT_CONFLICT', '잔여석이 부족해요', { remaining: snap.schedule.capacity - reservedOthers });
        const pricing = calcPricing({ pricePerPerson: b.pricePerPerson, partySize: input.partySize, depositMode: 'FULL', depositRate: 0, onsite: b.paymentMethod !== 'LINK' && b.paymentMethod !== 'PG' });
        Object.assign(data, { partySize: input.partySize, amountTotal: pricing.amountTotal, amountOnsite: pricing.amountOnsite, amountDeposit: b.paymentMethod === 'LINK' ? b.amountDeposit : pricing.amountDeposit });
      }
      if (input.requestNote !== undefined) data.requestNote = input.requestNote;
      if (input.amountPaidOnsite !== undefined) data.amountPaidOnsite = input.amountPaidOnsite;
      const updated = await tx.booking.update({ where: { id: b.id }, data, include: BOOKING_INCLUDE });
      await tx.bookingEvent.create({ data: { bookingId: b.id, fromStatus: b.status, toStatus: b.status, actorType: this.actor(m).type, actorId: m.userId, reason: 'owner patch', meta: input as any } });
      if (input.partySize !== undefined) await this.bookings.emitAvailability(tx, b.scheduleId, snap.remaining + b.partySize - input.partySize);
      return bookingView(updated, { includeEvents: false });
    });
  }

  // ---- B-08 명부 ----
  async manifest(m: MemberContext, scheduleId: string) {
    const s = await this.prisma.fishingSchedule.findFirst({ where: { id: scheduleId, businessId: m.businessId }, include: { product: { select: { name: true, departTime: true } } } });
    if (!s) throw notFound('일정');
    const bookings = await this.prisma.booking.findMany({ where: { scheduleId, status: { in: ['CONFIRMED', 'DEPARTURE_CONFIRMED', 'PENDING_APPROVAL', 'COMPLETED', 'NO_SHOW'] } }, include: { passengers: { orderBy: { isLeader: 'desc' } } }, orderBy: { createdAt: 'asc' } });
    await this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'schedule', targetId: scheduleId, action: 'MANIFEST_VIEW' } });
    return {
      schedule: { id: s.id, date: toKstDateString(s.date), departAt: s.departAt, status: s.status, productName: s.product.name, capacity: s.capacity },
      totalPassengers: bookings.reduce((n, b) => n + b.partySize, 0),
      boarded: bookings.reduce((n, b) => n + b.passengers.filter((p) => p.boardedAt).length, 0),
      bookings: bookings.map((b) => ({ id: b.id, bookingNo: b.bookingNo, status: b.status, guestName: b.guestName, guestPhone: b.guestPhone, partySize: b.partySize, paymentMethod: b.paymentMethod, amountPaid: b.amountPaid, amountOnsite: b.amountOnsite, amountPaidOnsite: b.amountPaidOnsite, requestNote: b.requestNote,
        passengers: b.passengers.map((p) => ({ id: p.id, name: p.name, phone: p.phone, isLeader: p.isLeader, boardedAt: p.boardedAt, version: p.version })) })),
    };
  }

  /** 4.2: 승선 체크는 승선 여부만 바꾼다. expectedVersion 불일치는 409 + 서버 상태 */
  async check(m: MemberContext, scheduleId: string, input: ManifestCheckInput) {
    return this.prisma.withTx(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; version: number; boarded_at: Date | null; booking_id: string }[]>`
        SELECT p.id, p.version, p.boarded_at, p.booking_id FROM booking_passengers p JOIN bookings b ON b.id = p.booking_id
        WHERE p.id = ${input.passengerId}::uuid AND b.schedule_id = ${scheduleId}::uuid AND b.business_id = ${m.businessId}::uuid FOR UPDATE OF p`;
      const p = rows[0];
      if (!p) throw notFound('승객');
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: p.booking_id }, select: { status: true } });
      if (['CANCELLED_CUSTOMER', 'CANCELLED_BUSINESS', 'EXPIRED', 'COMPLETED', 'NO_SHOW'].includes(booking.status)) throw new DomainError('INVALID_TRANSITION', '취소·완료된 예약은 체크할 수 없어요', { status: booking.status });
      if (p.version !== input.expectedVersion) throw new DomainError('VERSION_CONFLICT', '다른 기기에서 먼저 체크되었어요', { server: { boardedAt: p.boarded_at, version: p.version } });
      const updated = await tx.bookingPassenger.update({ where: { id: p.id }, data: { boardedAt: input.boarded ? new Date() : null, version: { increment: 1 } } });
      await tx.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'passenger', targetId: p.id, action: input.boarded ? 'BOARD' : 'UNBOARD', requestId: input.operationId } });
      return { id: updated.id, boardedAt: updated.boardedAt, version: updated.version };
    });
  }

  // ---- B-03 오늘 ----
  async today(m: MemberContext) {
    const today = toKstDateString(new Date());
    const tomorrow = toKstDateString(new Date(Date.now() + 86_400_000));
    const schedules = await this.prisma.fishingSchedule.findMany({
      where: { businessId: m.businessId, date: { gte: new Date(today), lte: new Date(tomorrow) } },
      include: { product: { select: { name: true, departTime: true } }, bookings: { where: { status: { in: ['PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED', 'PAYMENT_PROCESSING'] } }, select: { id: true, status: true, partySize: true, paymentMethod: true, amountPaid: true, amountDeposit: true } } },
      orderBy: { departAt: 'asc' },
    });
    const pendingApprovals = await this.prisma.booking.findMany({ where: { businessId: m.businessId, status: 'PENDING_APPROVAL' }, include: BOOKING_INCLUDE, orderBy: { approvalExpiresAt: 'asc' }, take: 20 });
    const unpaidLinks = await this.prisma.booking.count({ where: { businessId: m.businessId, status: 'CONFIRMED', paymentMethod: 'LINK', amountPaid: 0, schedule: { date: { gte: new Date(today) } } } });
    const todos: { kind: string; title: string; count?: number; scheduleId?: string; bookingId?: string }[] = [];
    if (pendingApprovals.length) todos.push({ kind: 'APPROVALS', title: `승인 대기 ${pendingApprovals.length}건`, count: pendingApprovals.length });
    for (const s of schedules) {
      const confirmed = s.bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'DEPARTURE_CONFIRMED');
      if (toKstDateString(s.date) === tomorrow && s.status === 'OPEN' && confirmed.length > 0) todos.push({ kind: 'DECISION', title: `내일 ${s.product.departTime} ${s.product.name} 출항 결정`, scheduleId: s.id });
    }
    if (unpaidLinks) todos.push({ kind: 'UNPAID_LINKS', title: `결제 링크 미결제 ${unpaidLinks}건`, count: unpaidLinks });
    return {
      date: today, todos,
      schedules: schedules.map((s) => ({ id: s.id, date: toKstDateString(s.date), departAt: s.departAt, status: s.status, productName: s.product.name, capacity: s.capacity,
        reserved: s.bookings.filter((b) => b.status !== 'PAYMENT_PROCESSING').reduce((n, b) => n + b.partySize, 0), pendingApproval: s.bookings.filter((b) => b.status === 'PENDING_APPROVAL').length, processingPayments: s.bookings.filter((b) => b.status === 'PAYMENT_PROCESSING').length })),
      pendingApprovals: pendingApprovals.map((b) => bookingView(b)),
    };
  }

  private occupying(b: { status: string; holdExpiresAt: Date | null }, now: Date) {
    return ['PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].includes(b.status) || (!!b.holdExpiresAt && b.holdExpiresAt > now);
  }

  private async notifyVars(tx: Tx, b: { businessId: string; scheduleId: string; partySize: number; bookingNo: string }) {
    const s = await tx.fishingSchedule.findUniqueOrThrow({ where: { id: b.scheduleId }, include: { product: { select: { name: true, departTime: true } }, business: { select: { name: true } } } });
    return { businessName: s.business.name, date: toKstDateString(s.date), departTime: s.product.departTime, partySize: b.partySize, bookingNo: b.bookingNo, productName: s.product.name };
  }
}
