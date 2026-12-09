import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { HOLD_MINUTES, calcPricing, calcRefund, refundQuoteFingerprint, toKstDateString, validateRules, type BookingDetailsInput, type CancelBookingInput, type CancellationRule, type HoldInput } from '@multtae/shared';
import type { Booking } from '@prisma/client';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationService } from '../notification/notification.service';
import { RealtimeService } from '../realtime/realtime.service';
import { RefundService } from '../payment/refund.service';
import type { Principal } from '../auth/principal';
import { BookingTransitionService } from './core/transition.service';
import { nextBookingNo } from './core/booking-no';
import { assertBookingAccess } from './core/access';
import { bookingView } from './core/booking-view';

export const BOOKING_INCLUDE = {
  schedule: { include: { product: { select: { id: true, name: true, departTime: true, returnTime: true, species: true } } } },
  passengers: true,
  payments: { include: { refunds: true } },
  business: { select: { id: true, name: true, slug: true, phone: true, meetingPoint: true } },
} as const;

/** 고객 측 예약: 홀드 → 정보 입력 → (결제는 PaymentService) → 조회·환불 미리보기·취소 */
@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly transitions: BookingTransitionService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
    private readonly refunds: RefundService,
  ) {}

  /** 6.2: 잠금 → DB 시각 → 잔여석 → HELD 삽입 (10분) */
  async hold(p: Principal, input: HoldInput, requestId?: string) {
    if (p.kind === 'booking') throw new DomainError('FORBIDDEN', '새 예약은 휴대폰 인증 후 진행해 주세요');
    const phone = p.phone;
    const userId = p.kind === 'user' ? p.userId : null;
    return this.prisma.withTx(async (tx) => {
      const snap = await this.inventory.lockAndSnapshot(tx, input.scheduleId);
      this.inventory.assertSellable(snap);
      this.inventory.assertCapacity(snap, input.partySize, requestId);
      const ctx = await this.loadSaleContext(tx, snap.schedule.product_id, snap.schedule.business_id);
      const pricing = calcPricing({ pricePerPerson: snap.schedule.price_per_person, partySize: input.partySize, depositMode: ctx.business.depositMode, depositRate: ctx.business.depositRate });
      const user = userId ? await tx.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
      const booking = await tx.booking.create({
        data: {
          bookingNo: await nextBookingNo(tx, snap.now), businessId: snap.schedule.business_id, scheduleId: snap.schedule.id, userId, guestName: user?.name ?? null, guestPhone: phone,
          partySize: input.partySize, status: 'HELD', source: 'WEB', holdExpiresAt: new Date(snap.now.getTime() + HOLD_MINUTES * 60_000),
          confirmModeSnapshot: ctx.business.confirmMode, pricePerPerson: snap.schedule.price_per_person, amountTotal: pricing.amountTotal, amountDeposit: pricing.amountDeposit, amountOnsite: pricing.amountOnsite,
          paymentMethod: pricing.amountDeposit > 0 ? 'PG' : 'ONSITE', policyId: ctx.policy.id, policyVersion: ctx.policy.version, policySnapshot: { name: ctx.policy.name, rules: ctx.policy.rules } as any,
        },
        include: BOOKING_INCLUDE,
      });
      await this.transitions.recordCreate(tx, booking, { type: 'CUSTOMER', id: userId }, { requestId });
      await this.emitAvailability(tx, snap.schedule.id, snap.remaining - input.partySize);
      return booking;
    });
  }

  /** 상품 정책(없으면 업체 기본) + 업체 설정. 유효 규정 없으면 판매 차단 (6.4) */
  async loadSaleContext(tx: Tx, productId: string, businessId: string) {
    const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, include: { policy: true } });
    const business = await tx.business.findUniqueOrThrow({ where: { id: businessId } });
    if (business.status !== 'ACTIVE') throw new DomainError('SCHEDULE_NOT_OPEN', '현재 예약을 받지 않는 업체예요');
    const policy = product.policy ?? (business.defaultPolicyId ? await tx.cancellationPolicy.findUnique({ where: { id: business.defaultPolicyId } }) : null);
    if (!policy || !validateRules(policy.rules as unknown as CancellationRule[])) throw new DomainError('INVALID_POLICY', '유효한 환불 규정이 없어 예약을 받을 수 없어요');
    return { product, business, policy: { ...policy, rules: policy.rules as unknown as CancellationRule[] } };
  }

  /** C-07: HELD → PENDING_PAYMENT. 홀드 만료 시각은 유지(연장 불가) */
  async submitDetails(p: Principal, bookingId: string, input: BookingDetailsInput) {
    return this.prisma.withTx(async (tx) => {
      const b = await this.transitions.lockBooking(tx, bookingId);
      assertBookingAccess(p, b);
      const now = await this.prisma.dbNow(tx);
      if ((b.status === 'HELD' || b.status === 'PENDING_PAYMENT') && b.holdExpiresAt && b.holdExpiresAt <= now) {
        await this.transitions.apply(tx, b, 'EXPIRE', { type: 'SYSTEM' });
        throw new DomainError('HOLD_EXPIRED', '홀드 시간이 끝나 자리를 다시 골라 주세요');
      }
      if (b.status !== 'HELD' && b.status !== 'PENDING_PAYMENT') throw new DomainError('INVALID_TRANSITION', '정보를 수정할 수 없는 상태예요', { status: b.status });
      if (input.passengers && input.passengers.length > b.partySize) throw new DomainError('VALIDATION', '동승자 수가 예약 인원을 넘어요');
      await tx.bookingPassenger.deleteMany({ where: { bookingId } });
      const passengers = input.passengers ?? [{ name: input.guestName, phone: input.guestPhone ?? b.guestPhone, isLeader: true }];
      if (!passengers.some((x) => x.isLeader)) passengers[0]!.isLeader = true;
      await tx.bookingPassenger.createMany({ data: passengers.map((x) => ({ bookingId, name: x.name, phone: x.phone ?? null, isLeader: !!x.isLeader })) });
      const data = { guestName: input.guestName, requestNote: input.requestNote ?? null };
      const updated = b.status === 'HELD'
        ? await this.transitions.apply(tx, b, 'SUBMIT_DETAILS', { type: 'CUSTOMER', id: p.kind === 'user' ? p.userId : null }, { data, expectedVersion: input.expectedVersion })
        : await tx.booking.update({ where: { id: b.id }, data: { ...data, version: { increment: 1 } } });
      // 선결제 0원(현장 결제 허용)이면 결제 없이 바로 확정/승인 대기로 가는 흐름은 2단계. 1단계는 PG 필수 또는 사장님 전화 예약.
      const full = await tx.booking.findUniqueOrThrow({ where: { id: updated.id }, include: { ...BOOKING_INCLUDE, events: { orderBy: { createdAt: 'asc' } } } });
      return bookingView(full, { includeEvents: true });
    });
  }

  async get(p: Principal, bookingId: string) {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: { ...BOOKING_INCLUDE, events: { orderBy: { createdAt: 'asc' } } } });
    if (!b) throw notFound('예약');
    assertBookingAccess(p, b);
    return bookingView(b, { includeEvents: true });
  }

  async listMine(p: Principal, status?: string, limit = 20, cursor?: string) {
    if (p.kind !== 'user') throw new DomainError('FORBIDDEN', '비회원은 예약번호로 조회해 주세요');
    const rows = await this.prisma.booking.findMany({
      where: { OR: [{ userId: p.userId }, { guestPhone: p.phone }], ...(status ? { status: status as any } : {}) },
      include: BOOKING_INCLUDE, orderBy: { createdAt: 'desc' }, take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const items = rows.slice(0, limit).map((b) => bookingView(b));
    return { items, nextCursor: rows.length > limit ? rows[limit]!.id : null };
  }

  /** 6.4: quoteId·policyVersion·calculatedAt 포함 미리보기 */
  async refundPreview(p: Principal, bookingId: string) {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: { schedule: true } });
    if (!b) throw notFound('예약');
    assertBookingAccess(p, b);
    const now = new Date();
    const quote = this.quote(b, b.schedule.departAt, now);
    return { quoteId: randomUUID(), bookingId: b.id, policyVersion: b.policyVersion, calculatedAt: now, cancellable: this.cancellable(b, b.schedule.departAt, now), ...quote };
  }

  private quote(b: Booking & { amountRefunded: number }, departAt: Date, now: Date, reservedRefund?: number) {
    const rules = ((b.policySnapshot as any)?.rules ?? []) as CancellationRule[];
    const r = calcRefund({ rules, departAt, cancelledAt: now, amountPaid: b.amountPaid, amountRefunded: reservedRefund ?? b.amountRefunded, basis: 'CUSTOMER' });
    return { refundPct: r.refundPct, refundAmount: r.refundAmount, daysBefore: r.daysBefore, appliedRule: r.appliedRule, amountPaid: b.amountPaid, fingerprint: refundQuoteFingerprint(r, b.policyVersion) };
  }

  private cancellable(b: Booking, departAt: Date, now: Date): { ok: boolean; reason?: string } {
    if (b.status === 'PAYMENT_PROCESSING') return { ok: false, reason: 'PAYMENT_PROCESSING' };
    if (!['HELD', 'PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].includes(b.status)) return { ok: false, reason: b.status };
    if (departAt <= now) return { ok: false, reason: 'DEPARTED' };
    return { ok: true };
  }

  /** 고객 취소: 잠금 아래 재계산, 클라이언트가 본 금액과 다르면 409 REFUND_MISMATCH */
  async cancel(p: Principal, bookingId: string, input: CancelBookingInput) {
    return this.prisma.withTx(async (tx) => {
      const b0 = await this.transitions.lockBooking(tx, bookingId);
      assertBookingAccess(p, b0);
      const snap = await this.inventory.lockAndSnapshot(tx, b0.scheduleId);
      const b = await this.transitions.lockBooking(tx, bookingId);
      const c = this.cancellable(b, snap.schedule.depart_at, snap.now);
      if (!c.ok) {
        if (c.reason === 'PAYMENT_PROCESSING') throw new DomainError('PAYMENT_PROCESSING', '결제 결과 확인 중이에요. 잠시 후 다시 시도해 주세요', undefined, true);
        if (c.reason === 'DEPARTED') throw new DomainError('INVALID_TRANSITION', '출항 이후에는 취소할 수 없어요');
        throw new DomainError('INVALID_TRANSITION', '취소할 수 없는 상태예요', { status: b.status });
      }
      const bal = await this.refunds.refundableBalance(tx, b.id);
      const q = this.quote(b, snap.schedule.depart_at, snap.now, bal.reserved);
      if (input.expectedRefundAmount !== undefined && input.expectedRefundAmount !== q.refundAmount) {
        throw new DomainError('REFUND_MISMATCH', '환불 금액이 바뀌었어요. 다시 확인해 주세요', { quote: { ...q, quoteId: randomUUID(), policyVersion: b.policyVersion, calculatedAt: snap.now } });
      }
      const updated = await this.transitions.apply(tx, b, 'CUSTOMER_CANCEL', { type: 'CUSTOMER', id: p.kind === 'user' ? p.userId : null }, {
        reason: 'customer cancel', meta: { refundPct: q.refundPct, refundAmount: q.refundAmount, daysBefore: q.daysBefore },
        data: { cancelReason: 'CUSTOMER', cancelNote: input.reasonNote ?? null, cancelledAt: snap.now },
      });
      if (q.refundAmount > 0) await this.refunds.register(tx, b, q.refundAmount, 'CUSTOMER', p.kind === 'user' ? p.userId : null);
      await tx.scheduledNotification.updateMany({ where: { dedupeKey: { in: [`approval-reminder:${b.id}`, `approval-timeout:${b.id}`, `link-unpaid:${b.id}`] }, sentAt: null }, data: { cancelledAt: snap.now } });
      await this.notifications.enqueue(tx, { type: 'BOOKING_CANCELLED_CUSTOMER', bookingId: b.id, dedupeKey: `cancelled:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { bookingNo: b.bookingNo, refundAmount: q.refundAmount, refundPct: q.refundPct } });
      await this.realtime.bookingChanged(tx, updated);
      await this.emitAvailability(tx, snap.schedule.id, snap.remaining + (this.wasOccupying(b, snap.now) ? b.partySize : 0));
      return { ...bookingView(updated), refund: { refundPct: q.refundPct, refundAmount: q.refundAmount } };
    });
  }

  private wasOccupying(b: Booking, now: Date) {
    return ['PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].includes(b.status) || (!!b.holdExpiresAt && b.holdExpiresAt > now);
  }

  async emitAvailability(tx: Tx, scheduleId: string, remainingHint: number) {
    const version = await this.inventory.bumpScheduleVersion(tx, scheduleId);
    await this.realtime.availabilityChanged(tx, scheduleId, Math.max(0, remainingHint), version);
  }
}

export { toKstDateString };
