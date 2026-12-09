import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { APPROVAL_CUTOFF_BEFORE_DEPART_MIN, APPROVAL_REMINDER_MIN, toKstDateString, type PaymentConfirmInput } from '@multtae/shared';
import type { Booking, Payment, PaymentAttempt } from '@prisma/client';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';
import { ENV, type Env } from '../config/env';
import { InventoryService } from '../inventory/inventory.service';
import { BookingTransitionService } from '../booking/core/transition.service';
import { NotificationService } from '../notification/notification.service';
import { RealtimeService } from '../realtime/realtime.service';
import { OutboxService } from '../outbox/outbox.service';
import { RefundService } from './refund.service';
import { GatewayRejectedError, GatewayTimeoutError, PAYMENT_GATEWAY, type GatewayPayment, type PaymentGateway } from './adapters/gateway.port';
import { PaymentLinkService } from './payment-link.service';

export type ConfirmOutcome =
  | { status: 'CONFIRMED' | 'PENDING_APPROVAL' | 'CANCELLED_BUSINESS' | 'LINK_PAID'; booking: Booking }
  | { status: 'PROCESSING'; attemptId: string; booking: Booking }
  | { status: 'FAILED'; code: string; message: string; booking: Booking };

/**
 * 6.9: 승인·취소를 영속 명령(payment_attempts)으로 기록하고 재조회로 수렴시킨다.
 */
@Injectable()
export class PaymentService {
  private readonly log = new Logger(PaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly transitions: BookingTransitionService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
    private readonly outbox: OutboxService,
    private readonly refunds: RefundService,
    private readonly links: PaymentLinkService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.outbox.register('PAYMENT_RECONCILE', (p: { attemptId?: string; paymentId?: string }) => (p.attemptId ? this.reconcileAttempt(p.attemptId) : this.reconcilePayment(p.paymentId!)));
  }

  // ---------- 준비 ----------
  /** 서버가 금액·주문번호를 확정한다. 기존 READY 주문이 있으면 재사용 */
  async prepare(bookingId: string, mode: 'WEB' | 'LINK') {
    return this.prisma.withTx(async (tx) => {
      const b = await this.transitions.lockBooking(tx, bookingId);
      const now = await this.prisma.dbNow(tx);
      const amount = this.payableAmount(b, mode, now);
      const existing = await tx.payment.findFirst({ where: { bookingId, status: 'READY' }, orderBy: { createdAt: 'desc' } });
      const payment = existing && existing.amount === amount ? existing : await tx.payment.create({ data: { bookingId, provider: this.gateway.provider, orderId: `${b.bookingNo}-${randomUUID().slice(0, 8)}`, amount } });
      const s = await tx.fishingSchedule.findUniqueOrThrow({ where: { id: b.scheduleId }, include: { product: { select: { name: true } }, business: { select: { name: true } } } });
      return {
        orderId: payment.orderId, amount: payment.amount, clientKey: this.env.TOSS_CLIENT_KEY ?? 'test_ck_fake', provider: this.gateway.provider,
        orderName: `${s.business.name} ${toKstDateString(s.date)} ${s.product.name} ${b.partySize}명`, customerName: b.guestName ?? '고객',
        bookingId: b.id, holdExpiresAt: b.holdExpiresAt,
      };
    });
  }

  private payableAmount(b: Booking, mode: 'WEB' | 'LINK', now: Date): number {
    if (mode === 'WEB') {
      if (b.status === 'PAYMENT_PROCESSING') throw new DomainError('PAYMENT_PROCESSING', '결제 결과를 확인하는 중이에요. 잠시 후 다시 확인해 주세요', { bookingId: b.id }, true);
      if (b.status !== 'PENDING_PAYMENT') throw new DomainError('INVALID_TRANSITION', '결제할 수 있는 상태가 아니에요', { status: b.status });
      if (!b.holdExpiresAt || b.holdExpiresAt <= now) throw new DomainError('HOLD_EXPIRED', '홀드 시간이 끝나 자리를 다시 골라 주세요');
      if (b.amountDeposit <= 0) throw new DomainError('VALIDATION', '선결제 금액이 없는 예약이에요');
      return b.amountDeposit;
    }
    if (b.status !== 'CONFIRMED' || b.paymentMethod !== 'LINK') throw new DomainError('PAYMENT_LINK_INVALID', '결제 링크를 사용할 수 없는 예약이에요');
    if (b.amountPaid > 0) throw new DomainError('PAYMENT_LINK_INVALID', '이미 결제가 완료된 예약이에요');
    return b.amountDeposit;
  }

  // ---------- 승인 ----------
  async confirm(bookingId: string, input: PaymentConfirmInput, mode: 'WEB' | 'LINK'): Promise<ConfirmOutcome> {
    // Phase A: 잠금 아래 검증 + PROCESSING 기록 (PG 호출 없음)
    const begun = await this.prisma.withTx(async (tx) => {
      const b0 = await this.transitions.lockBooking(tx, bookingId);
      await this.inventory.lockSchedule(tx, b0.scheduleId);
      const b = await this.transitions.lockBooking(tx, bookingId); // 일정 → 예약 순서 재잠금
      const now = await this.prisma.dbNow(tx);
      const payments = await tx.$queryRaw<Payment[]>`SELECT * FROM payments WHERE order_id = ${input.orderId} FOR UPDATE`;
      const pRow = payments[0];
      if (!pRow || (pRow as any).booking_id !== b.id) throw new DomainError('NOT_FOUND', '주문을 찾을 수 없어요');
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: pRow.id } });

      if (payment.amount !== input.amount) throw new DomainError('PAYMENT_AMOUNT_MISMATCH', '결제 금액이 예약 금액과 달라요', { expected: payment.amount, actual: input.amount });
      if (payment.status === 'DONE') return { kind: 'already' as const, booking: b };
      if (payment.status === 'PROCESSING' || payment.status === 'UNKNOWN') {
        const attempt = await tx.paymentAttempt.findFirst({ where: { paymentId: payment.id, operation: 'CONFIRM', status: { in: ['PROCESSING', 'UNKNOWN'] } }, orderBy: { requestedAt: 'desc' } });
        if (attempt) return { kind: 'inflight' as const, attempt, booking: b };
      }
      if (mode === 'WEB') {
        if (b.status !== 'PENDING_PAYMENT') throw new DomainError('INVALID_TRANSITION', '결제할 수 있는 상태가 아니에요', { status: b.status });
        if (!b.holdExpiresAt || b.holdExpiresAt <= now) {
          await this.transitions.apply(tx, b, 'EXPIRE', { type: 'SYSTEM' }, { reason: 'hold expired at payment' });
          throw new DomainError('HOLD_EXPIRED', '홀드 시간이 끝나 자리를 다시 골라 주세요');
        }
        const sched = await tx.fishingSchedule.findUniqueOrThrow({ where: { id: b.scheduleId } });
        if (sched.status !== 'OPEN') throw new DomainError('SCHEDULE_NOT_OPEN', '판매가 종료된 일정이에요', { status: sched.status });
      } else {
        this.payableAmount(b, 'LINK', now);
      }

      const attempt = await tx.paymentAttempt.create({ data: { paymentId: payment.id, operation: 'CONFIRM', operationId: `confirm:${randomUUID()}`, providerIdempotencyKey: randomUUID(), status: 'PROCESSING', meta: { mode } } });
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'PROCESSING', paymentKey: input.paymentKey } });
      const updated = mode === 'WEB' ? await this.transitions.apply(tx, b, 'START_PAYMENT', { type: 'CUSTOMER' }, { meta: { attemptId: attempt.id } }) : b;
      return { kind: 'begun' as const, attempt, booking: updated, payment: { ...payment, paymentKey: input.paymentKey } };
    });

    if (begun.kind === 'already') return this.outcomeFor(begun.booking, 'LINK_PAID');
    if (begun.kind === 'inflight') return { status: 'PROCESSING', attemptId: begun.attempt.id, booking: begun.booking };

    // Phase B: PG 호출 (트랜잭션 밖, 고정 멱등키)
    return this.runGateway(begun.attempt, begun.payment, begun.booking, input.paymentKey);
  }

  private async runGateway(attempt: PaymentAttempt, payment: Payment, booking: Booking, paymentKey: string): Promise<ConfirmOutcome> {
    try {
      const result = await this.gateway.confirm({ paymentKey, orderId: payment.orderId, amount: payment.amount, idempotencyKey: attempt.providerIdempotencyKey });
      return this.applySuccess(attempt.id, result);
    } catch (e) {
      if (e instanceof GatewayRejectedError) return this.applyRejected(attempt.id, e.code, e.message);
      if (e instanceof GatewayTimeoutError) {
        await this.prisma.$transaction(async (tx) => {
          await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'UNKNOWN', lastCheckedAt: new Date(), errorCode: 'TIMEOUT' } });
          await tx.payment.update({ where: { id: payment.id }, data: { status: 'UNKNOWN' } });
          await this.outbox.enqueue(tx, { type: 'PAYMENT_RECONCILE', aggregateId: booking.id, dedupeKey: `reconcile:${attempt.id}:${Date.now()}`, payload: { attemptId: attempt.id }, availableAt: new Date(Date.now() + 5_000) });
        });
        return { status: 'PROCESSING', attemptId: attempt.id, booking };
      }
      throw e;
    }
  }

  /** Phase C: PG 성공을 검증(paymentKey·orderId·금액)하고 잠금 아래 반영. 웹훅·대사에서도 호출 */
  private async applySuccess(attemptId: string, pg: GatewayPayment): Promise<ConfirmOutcome> {
    return this.prisma.withTx(async (tx) => {
      const attempt = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { payment: true } });
      const payment = attempt.payment;
      if (pg.status !== 'DONE' || pg.orderId !== payment.orderId || pg.totalAmount !== payment.amount || (payment.paymentKey && pg.paymentKey !== payment.paymentKey)) {
        throw new DomainError('PAYMENT_AMOUNT_MISMATCH', 'PG 승인 정보가 주문과 일치하지 않아요', { orderId: payment.orderId });
      }
      const b0 = await this.transitions.lockBooking(tx, payment.bookingId);
      const snap = await this.inventory.lockAndSnapshot(tx, b0.scheduleId);
      const b = await this.transitions.lockBooking(tx, payment.bookingId);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      if (fresh.status === 'DONE') return this.outcomeFor(b, b.paymentMethod === 'LINK' ? 'LINK_PAID' : (b.status as any));

      await tx.payment.update({ where: { id: payment.id }, data: { status: 'DONE', paymentKey: pg.paymentKey, method: pg.method, approvedAt: pg.approvedAt ? new Date(pg.approvedAt) : snap.now, raw: pg.raw as any } });
      await tx.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'SUCCEEDED', resolvedAt: snap.now, lastCheckedAt: snap.now } });

      // 6.9-5 뒤늦은 승인: 예약을 되살리지 않고 전액 보상 환불
      if (b.status !== 'PAYMENT_PROCESSING' && !(b.status === 'CONFIRMED' && b.paymentMethod === 'LINK')) {
        await tx.booking.update({ where: { id: b.id }, data: { amountPaid: { increment: payment.amount } } });
        await this.refunds.register(tx, b, payment.amount, b.cancelReason ?? 'BUSINESS', null);
        await tx.bookingEvent.create({ data: { bookingId: b.id, fromStatus: b.status, toStatus: b.status, actorType: 'SYSTEM', reason: 'late approval → compensating refund', meta: { paymentId: payment.id } } });
        this.log.warn(`late approval for booking ${b.id} in ${b.status}; compensating refund registered`);
        return { status: 'CANCELLED_BUSINESS', booking: b };
      }

      const business = await tx.business.findUniqueOrThrow({ where: { id: b.businessId } });
      const schedule = await tx.fishingSchedule.findUniqueOrThrow({ where: { id: b.scheduleId }, include: { product: true } });
      const vars = { businessName: business.name, date: toKstDateString(schedule.date), departTime: schedule.product.departTime, partySize: b.partySize, bookingNo: b.bookingNo, productName: schedule.product.name };

      if (b.paymentMethod === 'LINK') {
        const updated = await tx.booking.update({ where: { id: b.id }, data: { amountPaid: { increment: payment.amount }, version: { increment: 1 } } });
        await tx.bookingEvent.create({ data: { bookingId: b.id, fromStatus: b.status, toStatus: b.status, actorType: 'CUSTOMER', reason: 'payment link paid', meta: { paymentId: payment.id } } });
        await tx.paymentLink.updateMany({ where: { bookingId: b.id, consumedAt: null, revokedAt: null }, data: { consumedAt: snap.now } });
        await tx.scheduledNotification.updateMany({ where: { dedupeKey: `link-unpaid:${b.id}`, sentAt: null }, data: { cancelledAt: snap.now } });
        await this.notifications.enqueue(tx, { type: 'BOOKING_CONFIRMED', bookingId: b.id, dedupeKey: `confirmed:${b.id}:${payment.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars });
        await this.realtime.bookingChanged(tx, updated);
        return { status: 'LINK_PAID', booking: updated };
      }

      if (b.confirmModeSnapshot === 'INSTANT') {
        const updated = await this.transitions.apply(tx, b, 'PAYMENT_SUCCESS_INSTANT', { type: 'SYSTEM' }, { data: { amountPaid: { increment: payment.amount }, confirmedAt: snap.now }, meta: { paymentId: payment.id } });
        await this.notifications.enqueue(tx, { type: 'BOOKING_CONFIRMED', bookingId: b.id, dedupeKey: `confirmed:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars });
        await this.notifications.enqueue(tx, { type: 'OWNER_NEW_BOOKING', bookingId: b.id, dedupeKey: `owner-new:${b.id}`, target: { businessId: b.businessId, deeplink: `/bookings/${b.id}` }, vars: { ...vars, status: 'CONFIRMED' } });
        await this.afterOccupancyChange(tx, snap.schedule.id, updated, true);
        return { status: 'CONFIRMED', booking: updated };
      }

      // 6.6 승인 대기: 기한 = min(now + timeout, 출항 − cutoff). 이미 지났으면 승인 대기로 받지 않고 전액 환불
      const deadline = new Date(Math.min(snap.now.getTime() + business.approvalTimeoutMin * 60_000, schedule.departAt.getTime() - APPROVAL_CUTOFF_BEFORE_DEPART_MIN * 60_000));
      let updated = await this.transitions.apply(tx, b, 'PAYMENT_SUCCESS_APPROVAL', { type: 'SYSTEM' }, { data: { amountPaid: { increment: payment.amount }, approvalExpiresAt: deadline }, meta: { paymentId: payment.id } });
      if (deadline <= snap.now) {
        updated = await this.transitions.apply(tx, { ...updated }, 'APPROVAL_TIMEOUT', { type: 'SYSTEM' }, { data: { cancelReason: 'TIMEOUT', cancelledAt: snap.now, cancelNote: '승인 가능 시간이 지난 예약' } });
        await this.refunds.register(tx, updated, payment.amount, 'TIMEOUT', null);
        await this.notifications.enqueue(tx, { type: 'BOOKING_REJECTED', bookingId: b.id, dedupeKey: `rejected:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { ...vars, refundAmount: payment.amount } });
        await this.afterOccupancyChange(tx, snap.schedule.id, updated, true);
        return { status: 'CANCELLED_BUSINESS', booking: updated };
      }
      const deadlineText = deadline.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', month: 'numeric', day: 'numeric' });
      await this.notifications.enqueue(tx, { type: 'BOOKING_PENDING_APPROVAL', bookingId: b.id, dedupeKey: `pending:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { ...vars, approvalDeadline: deadlineText } });
      await this.notifications.enqueue(tx, { type: 'OWNER_NEW_BOOKING', bookingId: b.id, dedupeKey: `owner-new:${b.id}`, target: { businessId: b.businessId, deeplink: `/bookings/${b.id}` }, vars: { ...vars, status: 'PENDING_APPROVAL' } });
      await tx.scheduledNotification.createMany({
        skipDuplicates: true,
        data: [
          { type: 'OWNER_APPROVAL_REMINDER', target: { bookingId: b.id, businessId: b.businessId, approvalDeadline: deadlineText }, sendAt: new Date(snap.now.getTime() + APPROVAL_REMINDER_MIN * 60_000), dedupeKey: `approval-reminder:${b.id}` },
          { type: 'APPROVAL_TIMEOUT', target: { bookingId: b.id }, sendAt: deadline, dedupeKey: `approval-timeout:${b.id}` },
        ],
      });
      await this.afterOccupancyChange(tx, snap.schedule.id, updated, true);
      return { status: 'PENDING_APPROVAL', booking: updated };
    });
  }

  private async applyRejected(attemptId: string, code: string, message: string): Promise<ConfirmOutcome> {
    return this.prisma.withTx(async (tx) => {
      const attempt = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { payment: true } });
      const b0 = await this.transitions.lockBooking(tx, attempt.payment.bookingId);
      const snap = await this.inventory.lockAndSnapshot(tx, b0.scheduleId);
      const b = await this.transitions.lockBooking(tx, attempt.payment.bookingId);
      await tx.payment.update({ where: { id: attempt.paymentId }, data: { status: 'FAILED', raw: { code, message } } });
      await tx.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'FAILED', errorCode: code, resolvedAt: snap.now } });
      let updated = b;
      if (b.status === 'PAYMENT_PROCESSING') {
        const holdValid = !!b.holdExpiresAt && b.holdExpiresAt > snap.now;
        updated = await this.transitions.apply(tx, b, holdValid ? 'PAYMENT_NOT_APPROVED' : 'PAYMENT_NOT_APPROVED_EXPIRED', { type: 'SYSTEM' }, { reason: code });
        if (!holdValid) await this.afterOccupancyChange(tx, snap.schedule.id, updated, false);
      }
      return { status: 'FAILED', code, message, booking: updated };
    });
  }

  private async afterOccupancyChange(tx: Tx, scheduleId: string, b: Booking, bookingEvent: boolean) {
    const version = await this.inventory.bumpScheduleVersion(tx, scheduleId);
    const now = await this.prisma.dbNow(tx);
    const reserved = await this.inventory.countReserved(tx, scheduleId, now);
    const s = await tx.fishingSchedule.findUniqueOrThrow({ where: { id: scheduleId }, select: { capacity: true } });
    await this.realtime.availabilityChanged(tx, scheduleId, Math.max(0, s.capacity - reserved), version);
    if (bookingEvent) await this.realtime.bookingChanged(tx, b);
  }

  private outcomeFor(b: Booking, fallback: ConfirmOutcome['status']): ConfirmOutcome {
    const s = b.status;
    if (s === 'CONFIRMED' && b.paymentMethod === 'LINK') return { status: 'LINK_PAID', booking: b };
    if (s === 'CONFIRMED' || s === 'PENDING_APPROVAL' || s === 'CANCELLED_BUSINESS') return { status: s, booking: b };
    return { status: fallback as any, booking: b } as ConfirmOutcome;
  }

  // ---------- 대사 ----------
  /** UNKNOWN/PROCESSING 승인 시도를 PG 조회로 판정 (6.9-4). 미해소면 throw → outbox 재시도 */
  async reconcileAttempt(attemptId: string) {
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { id: attemptId }, include: { payment: true } });
    if (!attempt || attempt.status === 'SUCCEEDED' || attempt.status === 'FAILED') return;
    const pg = await this.gateway.lookupByOrderId(attempt.payment.orderId);
    await this.prisma.paymentAttempt.update({ where: { id: attemptId }, data: { lastCheckedAt: new Date() } });
    const ageMs = Date.now() - attempt.requestedAt.getTime();
    if (pg.status === 'DONE') {
      await this.applySuccess(attemptId, pg);
      return;
    }
    if (pg.status === 'ABORTED' || pg.status === 'EXPIRED' || pg.status === 'CANCELED' || (pg.status === 'NOT_FOUND' && ageMs > 2 * 60_000)) {
      await this.applyRejected(attemptId, `PG_${pg.status}`, 'PG에서 승인되지 않은 결제');
      return;
    }
    if (ageMs > 60_000) this.log.warn(`payment attempt ${attemptId} UNKNOWN for ${Math.round(ageMs / 1000)}s`);
    if (ageMs > 10 * 60_000) this.log.error(`payment attempt ${attemptId} UNKNOWN > 10min: 긴급 확인 대상`);
    throw new Error(`attempt ${attemptId} unresolved (pg=${pg.status})`);
  }

  /** 웹훅·일일 대사: 결제 단위로 PG 상태와 내부 원장을 맞춘다 */
  async reconcilePayment(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { attempts: true, refunds: true } });
    if (!payment) return;
    const pg = await this.gateway.lookupByOrderId(payment.orderId);
    if (pg.status === 'DONE' || pg.status === 'PARTIAL_CANCELED' || pg.status === 'CANCELED') {
      if (payment.status !== 'DONE' && payment.status !== 'PARTIAL_CANCELED' && payment.status !== 'CANCELED') {
        let attempt = payment.attempts.find((a) => a.operation === 'CONFIRM' && (a.status === 'PROCESSING' || a.status === 'UNKNOWN'));
        if (!attempt) {
          attempt = await this.prisma.paymentAttempt.create({ data: { paymentId, operation: 'CONFIRM', operationId: `confirm:webhook:${randomUUID()}`, providerIdempotencyKey: randomUUID(), status: 'UNKNOWN', meta: { source: 'reconcile' } } });
        }
        await this.applySuccess(attempt.id, { ...pg, status: 'DONE' });
      }
      for (const r of payment.refunds.filter((r) => r.status === 'UNKNOWN' || r.status === 'PROCESSING')) {
        await this.refunds.reconcileUnknown(r.id).catch(() => undefined);
      }
    } else if (pg.status === 'ABORTED' || pg.status === 'EXPIRED') {
      const attempt = payment.attempts.find((a) => a.operation === 'CONFIRM' && (a.status === 'PROCESSING' || a.status === 'UNKNOWN'));
      if (attempt) await this.applyRejected(attempt.id, `PG_${pg.status}`, 'PG에서 승인되지 않은 결제');
    }
  }

  // ---------- 웹훅 ----------
  /** 7.3: 서명 검증 → inbox 저장(유니크 이벤트 키) → 2xx. 처리는 outbox에서 PG 조회로 수렴 */
  async receiveWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const v = this.gateway.verifyWebhook(rawBody, headers);
    if (!v.ok) throw new DomainError('FORBIDDEN', `webhook rejected: ${v.reason}`);
    let body: any;
    try { body = JSON.parse(rawBody.toString('utf8')); } catch { throw new DomainError('VALIDATION', 'invalid json'); }
    const data = body?.data ?? {};
    const payloadHash = createHash('sha256').update(rawBody).digest('hex');
    const eventKey = body?.eventId ?? `${body?.eventType ?? 'EVENT'}:${data.orderId ?? data.paymentKey ?? ''}:${data.status ?? ''}:${body?.createdAt ?? payloadHash.slice(0, 16)}`;
    const provider = this.gateway.provider;
    const inbox = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.webhookInbox.findUnique({ where: { provider_eventKey: { provider, eventKey } } });
      if (existing) return null;
      const row = await tx.webhookInbox.create({ data: { provider, eventKey, payloadHash, payload: { eventType: body?.eventType, createdAt: body?.createdAt, orderId: data.orderId, status: data.status } } });
      if (data.orderId) {
        const payment = await tx.payment.findUnique({ where: { orderId: data.orderId }, select: { id: true, bookingId: true } });
        if (payment) {
          await this.outbox.enqueue(tx, { type: 'PAYMENT_RECONCILE', aggregateId: payment.bookingId, dedupeKey: `webhook:${row.id}`, payload: { paymentId: payment.id } });
          await tx.webhookInbox.update({ where: { id: row.id }, data: { status: 'PROCESSED', processedAt: new Date() } });
        } else {
          await tx.webhookInbox.update({ where: { id: row.id }, data: { status: 'IGNORED', processedAt: new Date(), lastError: 'unknown orderId' } });
        }
      } else {
        await tx.webhookInbox.update({ where: { id: row.id }, data: { status: 'IGNORED', processedAt: new Date(), lastError: 'no orderId' } });
      }
      return row;
    });
    return { received: true, duplicate: !inbox };
  }

  /** 8.2 reconcilePayments 크론: 진행 중/UNKNOWN 시도와 환불 */
  async sweepUnresolved() {
    const attempts = await this.prisma.paymentAttempt.findMany({ where: { status: { in: ['PROCESSING', 'UNKNOWN'] }, requestedAt: { lt: new Date(Date.now() - 30_000) } }, take: 50 });
    for (const a of attempts) await this.reconcileAttempt(a.id).catch((e) => this.log.warn(`reconcile ${a.id}: ${(e as Error).message}`));
    const refunds = await this.prisma.refund.findMany({ where: { status: { in: ['UNKNOWN', 'PROCESSING'] }, updatedAt: { lt: new Date(Date.now() - 30_000) } }, take: 50 });
    for (const r of refunds) await this.refunds.reconcileUnknown(r.id).catch(() => undefined);
    // 취소 예약의 미등록 환불 (6.9-7)
    const cancelled = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT b.id FROM bookings b WHERE b.status IN ('CANCELLED_BUSINESS','CANCELLED_CUSTOMER','EXPIRED') AND b.cancel_reason IN ('WEATHER','BUSINESS','REJECTED','TIMEOUT')
        AND b.amount_paid > (SELECT COALESCE(SUM(r.amount),0) FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE p.booking_id = b.id AND r.status <> 'FAILED') LIMIT 50`;
    for (const { id } of cancelled) {
      await this.prisma.withTx(async (tx) => {
        const b = await this.transitions.lockBooking(tx, id);
        const bal = await this.refunds.refundableBalance(tx, b.id);
        if (bal.balance > 0) {
          this.log.warn(`booking ${b.id}: registering missing refund ${bal.balance}`);
          await this.refunds.register(tx, b, bal.balance, b.cancelReason ?? 'BUSINESS', null);
        }
      });
    }
    return { attempts: attempts.length, refunds: refunds.length, missingRefunds: cancelled.length };
  }

  async getLinkBooking(token: string) {
    const link = await this.links.resolve(token);
    const b = link.booking;
    return {
      bookingId: b.id, bookingNo: b.bookingNo, status: b.status, guestName: b.guestName, partySize: b.partySize, amountDeposit: b.amountDeposit, amountPaid: b.amountPaid,
      business: { name: b.business.name, phone: b.business.phone }, schedule: { date: toKstDateString(b.schedule.date), departAt: b.schedule.departAt, productName: b.schedule.product.name }, expiresAt: link.expiresAt,
    };
  }
}

export { notFound };
