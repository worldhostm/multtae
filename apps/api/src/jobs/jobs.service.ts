import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron, CronExpression, Interval } from '@nestjs/schedule';
import { COMPLETE_AFTER_RETURN_HOURS, SCHEDULE_GENERATE_DAYS_AHEAD, toKstDateString } from '@multtae/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OutboxService } from '../outbox/outbox.service';
import { ENV, type Env } from '../config/env';
import { InventoryService } from '../inventory/inventory.service';
import { BookingTransitionService } from '../booking/core/transition.service';
import { RefundService } from '../payment/refund.service';
import { NotificationService } from '../notification/notification.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PaymentService } from '../payment/payment.service';
import { ProductService } from '../catalog/product.service';

/** 8.2 크론. 모두 멱등. 전역 작업은 트랜잭션 범위 advisory lock 으로 중복 실행 방지 */
@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly log = new Logger(JobsService.name);
  private stopping = false;
  private running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly inventory: InventoryService,
    private readonly transitions: BookingTransitionService,
    private readonly refunds: RefundService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
    private readonly payments: PaymentService,
    private readonly products: ProductService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleDestroy() {
    this.stopping = true; // 종료 시 신규 작업 선점 중단 (16.2)
  }

  private async guard(name: string, fn: () => Promise<unknown>) {
    if (!this.env.JOBS_ENABLED || this.stopping || this.running.has(name)) return;
    this.running.add(name);
    try {
      await fn();
    } catch (e) {
      this.log.error(`${name} failed: ${(e as Error).message}`);
    } finally {
      this.running.delete(name);
    }
  }

  @Interval(10_000)
  processOutbox() {
    return this.guard('processOutbox', async () => {
      let n = 0;
      do n = await this.outbox.processBatch(20); while (n > 0 && !this.stopping);
    });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  expireHolds() {
    return this.guard('expireHolds', () => this.expireHoldsNow());
  }

  /** 만료 HELD/PENDING_PAYMENT → EXPIRED (크론이 멈춰도 재고 계산은 이미 제외됨) */
  async expireHoldsNow() {
    const rows = await this.prisma.booking.findMany({ where: { status: { in: ['HELD', 'PENDING_PAYMENT'] }, holdExpiresAt: { lte: new Date() } }, select: { id: true, scheduleId: true }, take: 200 });
    for (const r of rows) {
      await this.prisma.withTx(async (tx) => {
        const snap = await this.inventory.lockAndSnapshot(tx, r.scheduleId);
        const b = await this.transitions.lockBooking(tx, r.id);
        if ((b.status !== 'HELD' && b.status !== 'PENDING_PAYMENT') || !b.holdExpiresAt || b.holdExpiresAt > snap.now) return;
        const u = await this.transitions.apply(tx, b, 'EXPIRE', { type: 'SYSTEM' }, { reason: 'hold expired' });
        await this.realtime.bookingChanged(tx, u);
        const v = await this.inventory.bumpScheduleVersion(tx, r.scheduleId);
        await this.realtime.availabilityChanged(tx, r.scheduleId, snap.remaining, v);
      }).catch((e) => this.log.warn(`expire ${r.id}: ${(e as Error).message}`));
    }
    return rows.length;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  scheduledNotifications() {
    return this.guard('scheduledNotifications', () => this.processScheduledNow());
  }

  /** scheduled_notifications: 승인 재알림·자동 거절·D-1 출항 결정 요청·결제 링크 미결제 */
  async processScheduledNow() {
    const due = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; type: string; target: any }[]>`
        SELECT id, type, target FROM scheduled_notifications WHERE sent_at IS NULL AND cancelled_at IS NULL AND send_at <= clock_timestamp() ORDER BY send_at LIMIT 100 FOR UPDATE SKIP LOCKED`;
      if (rows.length) await tx.$executeRaw`UPDATE scheduled_notifications SET sent_at = now() WHERE id = ANY(${rows.map((r) => r.id)}::uuid[])`;
      return rows;
    });
    for (const n of due) {
      try {
        switch (n.type) {
          case 'APPROVAL_TIMEOUT': await this.autoReject(n.target.bookingId); break;
          case 'OWNER_APPROVAL_REMINDER': await this.approvalReminder(n.target.bookingId, n.target.approvalDeadline); break;
          case 'OWNER_DECISION_REQUEST': await this.decisionRequest(n.target.scheduleId); break;
          case 'LINK_UNPAID': await this.linkUnpaid(n.target.bookingId); break;
          default: this.log.warn(`unknown scheduled type ${n.type}`);
        }
      } catch (e) {
        this.log.error(`scheduled ${n.type} ${n.id}: ${(e as Error).message}`);
      }
    }
    return due.length;
  }

  /** 6.6 자동 거절: 상태가 여전히 PENDING_APPROVAL인지 확인 후 수행 */
  async autoReject(bookingId: string) {
    await this.prisma.withTx(async (tx) => {
      const b0 = await this.transitions.lockBooking(tx, bookingId);
      const snap = await this.inventory.lockAndSnapshot(tx, b0.scheduleId);
      const b = await this.transitions.lockBooking(tx, bookingId);
      if (b.status !== 'PENDING_APPROVAL') return;
      if (b.approvalExpiresAt && b.approvalExpiresAt > snap.now) return;
      const u = await this.transitions.apply(tx, b, 'APPROVAL_TIMEOUT', { type: 'SYSTEM' }, { reason: 'approval timeout', data: { cancelReason: 'TIMEOUT', cancelledAt: snap.now, cancelNote: '승인 기한 초과' } });
      const bal = await this.refunds.refundableBalance(tx, b.id);
      await this.refunds.register(tx, b, bal.balance, 'TIMEOUT', null);
      const s = await tx.fishingSchedule.findUniqueOrThrow({ where: { id: b.scheduleId }, include: { business: { select: { name: true } } } });
      await this.notifications.enqueue(tx, { type: 'BOOKING_REJECTED', bookingId: b.id, dedupeKey: `rejected:${b.id}`, target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` }, vars: { businessName: s.business.name, bookingNo: b.bookingNo, refundAmount: bal.balance } });
      await this.realtime.bookingChanged(tx, u);
      const v = await this.inventory.bumpScheduleVersion(tx, b.scheduleId);
      await this.realtime.availabilityChanged(tx, b.scheduleId, snap.remaining + b.partySize, v);
    });
  }

  private async approvalReminder(bookingId: string, deadline: string) {
    await this.prisma.$transaction(async (tx) => {
      const b = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!b || b.status !== 'PENDING_APPROVAL') return;
      await this.notifications.enqueue(tx, { type: 'OWNER_APPROVAL_REMINDER', bookingId, dedupeKey: `approval-reminder:${bookingId}`, target: { businessId: b.businessId, deeplink: `/bookings/${bookingId}` }, vars: { bookingNo: b.bookingNo, approvalDeadline: deadline } });
    });
  }

  private async decisionRequest(scheduleId: string) {
    await this.prisma.$transaction(async (tx) => {
      const s = await tx.fishingSchedule.findUnique({ where: { id: scheduleId }, include: { product: true, bookings: { where: { status: { in: ['CONFIRMED', 'PENDING_APPROVAL'] } } } } });
      if (!s || s.status !== 'OPEN' || s.bookings.length === 0) return;
      await this.notifications.enqueue(tx, { type: 'OWNER_DECISION_REQUEST', dedupeKey: `decision-request:${scheduleId}`, target: { businessId: s.businessId, deeplink: `/departure/${scheduleId}` }, vars: { date: toKstDateString(s.date), departTime: s.product.departTime, productName: s.product.name, partySize: s.bookings.reduce((n, b) => n + b.partySize, 0) } });
    });
  }

  private async linkUnpaid(bookingId: string) {
    await this.prisma.$transaction(async (tx) => {
      const b = await tx.booking.findUnique({ where: { id: bookingId }, include: { schedule: true } });
      if (!b || b.status !== 'CONFIRMED' || b.amountPaid > 0) return;
      await this.notifications.enqueue(tx, { type: 'OWNER_PAYMENT_LINK_UNPAID', bookingId, dedupeKey: `link-unpaid:${bookingId}`, target: { businessId: b.businessId, deeplink: `/bookings/${bookingId}` }, vars: { guestName: b.guestName ?? '', date: toKstDateString(b.schedule.date), bookingNo: b.bookingNo } });
    });
  }

  /** D-1 16:00 KST 출항 결정 요청 등록 (매시 실행, dedupe) */
  @Cron('0 * * * *')
  registerDailyNotifications() {
    return this.guard('registerDailyNotifications', async () => {
      const tomorrow = toKstDateString(new Date(Date.now() + 86_400_000));
      const schedules = await this.prisma.fishingSchedule.findMany({ where: { date: new Date(tomorrow), status: 'OPEN' }, select: { id: true } });
      if (!schedules.length) return;
      const sendAt = new Date(`${toKstDateString(new Date())}T16:00:00+09:00`);
      await this.prisma.scheduledNotification.createMany({ skipDuplicates: true, data: schedules.map((s) => ({ type: 'OWNER_DECISION_REQUEST', target: { scheduleId: s.id }, sendAt, dedupeKey: `decision-request:${s.id}` })) });
    });
  }

  @Cron('0 18 * * *') // 03:00 KST
  generateSchedules() {
    return this.guard('generateSchedules', () => this.withAdvisoryLock(1001, () => this.products.generateSchedules(null, SCHEDULE_GENERATE_DAYS_AHEAD)));
  }

  @Cron(CronExpression.EVERY_HOUR)
  completeSchedules() {
    return this.guard('completeSchedules', () => this.completeSchedulesNow());
  }

  /** 입항 + 6시간 지난 CONFIRMED/DEPARTURE_CONFIRMED → COMPLETED, 일정 DONE */
  async completeSchedulesNow() {
    const cutoff = new Date(Date.now() - COMPLETE_AFTER_RETURN_HOURS * 3_600_000);
    const schedules = await this.prisma.fishingSchedule.findMany({ where: { returnAt: { lte: cutoff }, status: { in: ['OPEN', 'CLOSED', 'DEPARTURE_CONFIRMED'] } }, select: { id: true }, take: 100 });
    for (const s of schedules) {
      await this.prisma.withTx(async (tx) => {
        await this.inventory.lockSchedule(tx, s.id);
        const bookings = await this.transitions.lockActiveBookingsOfSchedule(tx, s.id);
        for (const b of bookings) {
          if (b.status === 'CONFIRMED' || b.status === 'DEPARTURE_CONFIRMED') await this.transitions.apply(tx, b, 'COMPLETE', { type: 'SYSTEM' }, { reason: 'schedule done' });
          else if (b.status === 'HELD' || b.status === 'PENDING_PAYMENT') await this.transitions.apply(tx, b, 'EXPIRE', { type: 'SYSTEM' }, { reason: 'schedule done' });
          // PENDING_APPROVAL / PAYMENT_PROCESSING 은 각자 타임아웃·대사로 해소. 종료 일정 재판매 금지는 status DONE 이 보장.
        }
        await tx.fishingSchedule.update({ where: { id: s.id }, data: { status: 'DONE', version: { increment: 1 } } });
      }).catch((e) => this.log.warn(`complete ${s.id}: ${(e as Error).message}`));
    }
    return schedules.length;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  reconcilePayments() {
    return this.guard('reconcilePayments', () => this.payments.sweepUnresolved());
  }

  @Cron('0 16 * * *') // 01:00 KST: 멱등 레코드·만료 OTP 정리 (purgePersonalData 1단계 최소 범위)
  purge() {
    return this.guard('purge', async () => {
      await this.prisma.idempotencyRequest.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await this.prisma.phoneVerification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 86_400_000) } } });
      await this.prisma.outbox.deleteMany({ where: { status: 'DONE', updatedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
      // 승선 명부 파기는 보존 정책표 승인 후 MANIFEST_RETENTION_POLICY_VERSION 에 따라 활성화 (11.2)
    });
  }

  private async withAdvisoryLock<T>(key: number, fn: () => Promise<T>): Promise<T | null> {
    const got = await this.prisma.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_lock(${key}) AS ok`;
    if (!got[0]?.ok) return null;
    try {
      return await fn();
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(${key})`;
    }
  }
}
