import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { toKstDateString, type DecisionInput } from '@multtae/shared';
import type { Booking } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';
import type { MemberContext } from '../auth/principal';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationService } from '../notification/notification.service';
import { RealtimeService } from '../realtime/realtime.service';
import { RefundService } from '../payment/refund.service';
import { BookingTransitionService } from './core/transition.service';

/**
 * 6.5 B-07 출항 결정·기상 취소 일괄 처리.
 * 미리보기 → (Idempotency-Key, expectedVersion) 실행 → 동일 트랜잭션에 일정·예약·이벤트·환불·알림 outbox → 202 {operationId} → 결과 조회.
 */
@Injectable()
export class DecisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly transitions: BookingTransitionService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
    private readonly refunds: RefundService,
  ) {}

  async preview(m: MemberContext, scheduleId: string) {
    const s = await this.prisma.fishingSchedule.findFirst({ where: { id: scheduleId, businessId: m.businessId }, include: { product: { select: { name: true, departTime: true } } } });
    if (!s) throw notFound('일정');
    const bookings = await this.prisma.booking.findMany({ where: { scheduleId, status: { in: ['HELD', 'PENDING_PAYMENT', 'PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'] } } });
    const now = new Date();
    const summary = await this.summarize(bookings, now);
    const alternatives = await this.prisma.fishingSchedule.findMany({ where: { businessId: m.businessId, productId: s.productId, status: 'OPEN', departAt: { gt: s.departAt } }, orderBy: { departAt: 'asc' }, take: 3, select: { id: true, date: true, departAt: true, capacity: true } });
    return {
      schedule: { id: s.id, date: toKstDateString(s.date), departAt: s.departAt, status: s.status, productName: s.product.name, version: s.version },
      scheduleVersion: s.version,
      ...summary,
      canDepart: summary.pendingApproval === 0 && summary.processingPayments === 0 && s.status === 'OPEN',
      blockers: [...(summary.pendingApproval ? ['PENDING_APPROVAL'] : []), ...(summary.processingPayments ? ['PAYMENT_PROCESSING'] : [])],
      alternatives: alternatives.map((a) => ({ ...a, date: toKstDateString(a.date) })),
      note: '미리보기 이후 예약이 변동될 수 있어요. 실행 시 다시 계산합니다.',
    };
  }

  private async summarize(bookings: Booking[], now: Date) {
    const active = bookings.filter((b) => ['PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].includes(b.status) || (b.holdExpiresAt && b.holdExpiresAt > now));
    const confirmed = active.filter((b) => b.status === 'CONFIRMED' || b.status === 'DEPARTURE_CONFIRMED');
    let refundTotal = 0;
    for (const b of active) refundTotal += Math.max(0, b.amountPaid - b.amountRefunded);
    return {
      totalBookings: active.length,
      totalPassengers: active.reduce((n, b) => n + b.partySize, 0),
      confirmed: confirmed.length,
      confirmedPassengers: confirmed.reduce((n, b) => n + b.partySize, 0),
      pendingApproval: active.filter((b) => b.status === 'PENDING_APPROVAL').length,
      processingPayments: active.filter((b) => b.status === 'PAYMENT_PROCESSING').length,
      unpaidHolds: active.filter((b) => b.status === 'HELD' || b.status === 'PENDING_PAYMENT').length,
      refundTotal,
      bookings: active.map((b) => ({ id: b.id, bookingNo: b.bookingNo, status: b.status, guestName: b.guestName, partySize: b.partySize, amountPaid: b.amountPaid, refundExpected: Math.max(0, b.amountPaid - b.amountRefunded) })),
    };
  }

  async execute(m: MemberContext, scheduleId: string, input: DecisionInput, requestId?: string) {
    const operationId = randomUUID();
    const actor = { type: m.role === 'STAFF' ? ('STAFF' as const) : ('OWNER' as const), id: m.userId };
    return this.prisma.withTx(async (tx) => {
      const snap = await this.inventory.lockAndSnapshot(tx, scheduleId);
      const s = snap.schedule;
      if (s.business_id !== m.businessId) throw notFound('일정');
      if (s.version !== input.expectedVersion) {
        throw new DomainError('SCHEDULE_VERSION_CONFLICT', '미리보기 이후 예약이 바뀌었어요. 다시 확인해 주세요', { preview: await this.preview(m, scheduleId) });
      }
      if (['CANCELLED_WEATHER', 'CANCELLED_BUSINESS', 'DONE'].includes(s.status)) throw new DomainError('INVALID_TRANSITION', '이미 종료·취소된 일정이에요', { status: s.status });
      const bookings = await this.transitions.lockActiveBookingsOfSchedule(tx, scheduleId);
      const biz = await tx.business.findUniqueOrThrow({ where: { id: m.businessId }, select: { name: true, meetingPoint: true } });
      const product = await tx.product.findUniqueOrThrow({ where: { id: s.product_id }, select: { name: true, departTime: true } });
      const vars = { businessName: biz.name, date: toKstDateString(s.date), departTime: product.departTime, productName: product.name, meetingPoint: (biz.meetingPoint as any)?.name };
      const results: { bookingId: string; bookingNo: string; from: string; to: string; refundRegistered: number }[] = [];

      if (input.decision === 'DEPART') {
        if (s.status === 'DEPARTURE_CONFIRMED') throw new DomainError('INVALID_TRANSITION', '이미 출항 확정된 일정이에요');
        const blockers = bookings.filter((b) => b.status === 'PENDING_APPROVAL' || b.status === 'PAYMENT_PROCESSING');
        if (blockers.length) throw new DomainError('DECISION_BLOCKED', '승인 대기·결제 확인 중인 예약을 먼저 처리해 주세요', { bookings: blockers.map((b) => ({ id: b.id, bookingNo: b.bookingNo, status: b.status })) });
        for (const b of bookings) {
          if (b.status === 'HELD' || b.status === 'PENDING_PAYMENT') {
            const u = await this.transitions.apply(tx, b, 'EXPIRE', { type: 'SYSTEM' }, { reason: 'departure confirmed' });
            results.push({ bookingId: b.id, bookingNo: b.bookingNo, from: b.status, to: u.status, refundRegistered: 0 });
          } else if (b.status === 'CONFIRMED') {
            const u = await this.transitions.apply(tx, b, 'DEPART', actor, { meta: { operationId } });
            await this.notifications.enqueue(tx, { type: 'DEPARTURE_CONFIRMED', bookingId: b.id, dedupeKey: `depart:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { ...vars, bookingNo: b.bookingNo } });
            await this.realtime.bookingChanged(tx, u);
            results.push({ bookingId: b.id, bookingNo: b.bookingNo, from: b.status, to: u.status, refundRegistered: 0 });
          }
        }
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { status: 'DEPARTURE_CONFIRMED', decisionAt: snap.now, decisionNote: input.note ?? null, version: { increment: 1 } } });
      } else {
        const reason = input.decision === 'CANCEL_WEATHER' ? 'WEATHER' : 'BUSINESS';
        for (const b of bookings) {
          const isHold = b.status === 'HELD' || b.status === 'PENDING_PAYMENT';
          const u = await this.transitions.apply(tx, b, 'BUSINESS_CANCEL', { type: 'SYSTEM', id: m.userId }, { reason: input.decision, meta: { operationId }, data: { cancelReason: reason, cancelNote: input.note ?? null, cancelledAt: snap.now } });
          const bal = await this.refunds.refundableBalance(tx, b.id);
          const { registered } = await this.refunds.register(tx, b, bal.balance, reason, m.userId);
          await tx.scheduledNotification.updateMany({ where: { dedupeKey: { in: [`approval-reminder:${b.id}`, `approval-timeout:${b.id}`, `link-unpaid:${b.id}`] }, sentAt: null }, data: { cancelledAt: snap.now } });
          if (!isHold || b.amountPaid > 0) {
            await this.notifications.enqueue(tx, { type: 'SCHEDULE_CANCELLED_WEATHER', bookingId: b.id, dedupeKey: `sched-cancel:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { ...vars, bookingNo: b.bookingNo, refundAmount: bal.balance } });
          }
          await this.realtime.bookingChanged(tx, u);
          results.push({ bookingId: b.id, bookingNo: b.bookingNo, from: b.status, to: u.status, refundRegistered: registered });
        }
        await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { status: input.decision === 'CANCEL_WEATHER' ? 'CANCELLED_WEATHER' : 'CANCELLED_BUSINESS', decisionAt: snap.now, decisionNote: input.note ?? null, version: { increment: 1 } } });
      }
      await tx.scheduledNotification.updateMany({ where: { dedupeKey: `decision-request:${scheduleId}`, sentAt: null }, data: { cancelledAt: snap.now } });
      await tx.scheduleDecisionRecord.create({ data: { scheduleId, operationId, decision: input.decision, scheduleVersion: s.version, actorId: m.userId, note: input.note, summary: { results, requestId } as any } });
      await tx.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'schedule', targetId: scheduleId, action: `DECISION_${input.decision}`, requestId, meta: { operationId, count: results.length } } });
      await this.realtime.availabilityChanged(tx, scheduleId, 0, s.version + 1);
      return { operationId, decision: input.decision, affected: results.length, results };
    });
  }

  /** 예약별 취소 상태, 환불 완료/대기/확인 필요, 알림 접수/전달/실패 */
  async result(m: MemberContext, scheduleId: string, operationId?: string) {
    const rec = operationId
      ? await this.prisma.scheduleDecisionRecord.findFirst({ where: { operationId, scheduleId, schedule: { businessId: m.businessId } } })
      : await this.prisma.scheduleDecisionRecord.findFirst({ where: { scheduleId, schedule: { businessId: m.businessId } }, orderBy: { createdAt: 'desc' } });
    if (!rec) throw notFound('처리 결과');
    const summary = rec.summary as any as { results: { bookingId: string; from: string; to: string }[] };
    const fromStatus = new Map(summary.results.map((r) => [r.bookingId, r.from]));
    const ids = summary.results.map((r) => r.bookingId);
    const bookings = await this.prisma.booking.findMany({ where: { id: { in: ids } }, include: { payments: { include: { refunds: true } } } });
    const notifType = rec.decision === 'DEPART' ? 'DEPARTURE_CONFIRMED' : 'SCHEDULE_CANCELLED_WEATHER';
    const delivery = await this.notifications.deliveryStatusForBooking(ids, notifType);
    const rows = bookings.map((b) => {
      const refunds = b.payments.flatMap((p) => p.refunds);
      const refundStatus = refunds.length === 0 ? (b.amountPaid > 0 && rec.decision !== 'DEPART' ? 'NEEDS_REVIEW' : 'NONE') : refunds.every((r) => r.status === 'DONE') ? 'DONE' : refunds.some((r) => r.status === 'FAILED') ? 'FAILED' : 'PENDING';
      const d = delivery.get(b.id);
      const wasUnpaidHold = ['HELD', 'PENDING_PAYMENT'].includes(fromStatus.get(b.id) ?? '') && b.amountPaid === 0;
      const notification = d ?? (wasUnpaidHold ? { status: 'NOT_REQUIRED' as const, channels: [] } : { status: 'QUEUED' as const, channels: [] });
      return { bookingId: b.id, bookingNo: b.bookingNo, guestName: b.guestName, partySize: b.partySize, status: b.status, amountPaid: b.amountPaid, amountRefunded: b.amountRefunded,
        refund: { status: refundStatus, items: refunds.map((r) => ({ amount: r.amount, status: r.status })) }, notification };
    });
    const allRefundsDone = rows.every((r) => r.refund.status === 'DONE' || r.refund.status === 'NONE');
    const allNotified = rows.every((r) => ['DELIVERED', 'ACCEPTED', 'NOT_REQUIRED'].includes(r.notification.status));
    return { operationId: rec.operationId, decision: rec.decision, createdAt: rec.createdAt, complete: allRefundsDone && allNotified, allRefundsDone, allNotified, bookings: rows };
  }
}
