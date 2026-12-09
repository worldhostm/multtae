import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { CancelReason } from '@prisma/client';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { OutboxService } from '../outbox/outbox.service';
import { NotificationService } from '../notification/notification.service';
import { GatewayRejectedError, GatewayTimeoutError, PAYMENT_GATEWAY, type PaymentGateway } from './adapters/gateway.port';

/**
 * 6.9-6: 결제 행 잠금 아래 환불 가능 잔액을 계산해 operation 하나를 등록한다.
 * 실행은 outbox(REFUND_EXECUTE). 타임아웃은 UNKNOWN → PG 취소 이력 조회로 수렴. 새 환불을 중복 생성하지 않는다.
 */
@Injectable()
export class RefundService {
  private readonly log = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {
    this.outbox.register('REFUND_EXECUTE', (p: { refundId: string }) => this.execute(p.refundId));
  }

  /** 예약의 DONE 결제들에 대해 requested 금액까지 환불을 등록한다. 반환: 등록 금액 */
  async register(tx: Tx, booking: { id: string; bookingNo: string; guestPhone: string; userId: string | null }, requested: number, reason: CancelReason, requestedBy?: string | null): Promise<{ registered: number; refundIds: string[] }> {
    if (requested <= 0) return { registered: 0, refundIds: [] };
    const payments = await tx.$queryRaw<{ id: string; amount: number; payment_key: string | null }[]>`
      SELECT id, amount, payment_key FROM payments WHERE booking_id = ${booking.id}::uuid AND status IN ('DONE','PARTIAL_CANCELED') ORDER BY created_at FOR UPDATE`;
    let left = requested;
    let registered = 0;
    const refundIds: string[] = [];
    for (const p of payments) {
      if (left <= 0) break;
      const reserved = await tx.$queryRaw<{ s: number | bigint | null }[]>`SELECT COALESCE(SUM(amount),0) AS s FROM refunds WHERE payment_id = ${p.id}::uuid AND status <> 'FAILED'`;
      const available = p.amount - Number(reserved[0]?.s ?? 0);
      const amount = Math.min(available, left);
      if (amount <= 0) continue;
      const refund = await tx.refund.create({ data: { paymentId: p.id, operationId: `refund:${randomUUID()}`, amount, reason, requestedBy: requestedBy ?? null } });
      await this.outbox.enqueue(tx, { type: 'REFUND_EXECUTE', aggregateId: booking.id, dedupeKey: `refund:${refund.id}`, payload: { refundId: refund.id } });
      left -= amount;
      registered += amount;
      refundIds.push(refund.id);
    }
    return { registered, refundIds };
  }

  /** 기수납액 − 예약된 환불(REQUESTED/PROCESSING/UNKNOWN/DONE) */
  async refundableBalance(tx: Tx, bookingId: string): Promise<{ paid: number; reserved: number; balance: number }> {
    const r = await tx.$queryRaw<{ paid: number | bigint | null; reserved: number | bigint | null }[]>`
      SELECT (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.booking_id = ${bookingId}::uuid AND p.status IN ('DONE','PARTIAL_CANCELED','CANCELED')) AS paid,
             (SELECT COALESCE(SUM(r.amount),0) FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE p.booking_id = ${bookingId}::uuid AND r.status <> 'FAILED') AS reserved`;
    const paid = Number(r[0]?.paid ?? 0);
    const reserved = Number(r[0]?.reserved ?? 0);
    return { paid, reserved, balance: Math.max(0, paid - reserved) };
  }

  /** outbox 워커 */
  async execute(refundId: string) {
    const claimed = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; status: string; amount: number; operation_id: string; payment_id: string; reason: string }[]>`SELECT id, status, amount, operation_id, payment_id, reason FROM refunds WHERE id = ${refundId}::uuid FOR UPDATE`;
      const r = rows[0];
      if (!r) throw new Error('refund not found');
      if (r.status === 'DONE' || r.status === 'FAILED') return null;
      await tx.refund.update({ where: { id: r.id }, data: { status: 'PROCESSING', attempts: { increment: 1 } } });
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: r.payment_id }, include: { booking: true } });
      return { refund: r, payment };
    });
    if (!claimed) return;
    const { refund, payment } = claimed;
    if (!payment.paymentKey) {
      await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'FAILED', lastError: 'payment has no paymentKey' } });
      return;
    }
    try {
      const result = await this.gateway.cancel({ paymentKey: payment.paymentKey, cancelAmount: refund.amount, cancelReason: reasonText(refund.reason), idempotencyKey: refund.operation_id });
      const tx = result.cancels?.find((c) => c.cancelAmount === refund.amount && c.cancelStatus === 'DONE');
      await this.markDone(refund.id, payment.id, payment.bookingId, refund.amount, tx?.transactionKey ?? null, result);
    } catch (e) {
      if (e instanceof GatewayTimeoutError) {
        await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'UNKNOWN', lastError: e.message.slice(0, 300) } });
        await this.reconcileUnknown(refund.id);
        return;
      }
      if (e instanceof GatewayRejectedError) {
        // 이미 취소된 경우(재시도 등)인지 PG 조회로 확인
        const resolved = await this.reconcileUnknown(refund.id).catch(() => false);
        if (resolved) return;
        this.log.error(`refund ${refund.id} rejected: ${e.code} ${e.message}`);
        await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'FAILED', lastError: `${e.code}: ${e.message}`.slice(0, 300) } });
        return;
      }
      throw e;
    }
  }

  /** UNKNOWN 환불을 PG 취소 이력으로 판정. 반환: 해소 여부 */
  async reconcileUnknown(refundId: string): Promise<boolean> {
    const refund = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: { include: { refunds: true } } } });
    if (!refund || refund.status === 'DONE' || refund.status === 'FAILED') return true;
    const pg = await this.gateway.lookupByOrderId(refund.payment.orderId);
    const matchedKeys = new Set(refund.payment.refunds.filter((r) => r.status === 'DONE' && r.providerTxKey).map((r) => r.providerTxKey));
    const candidate = (pg.cancels ?? []).find((c) => c.cancelStatus === 'DONE' && c.cancelAmount === refund.amount && !matchedKeys.has(c.transactionKey));
    if (candidate) {
      await this.markDone(refund.id, refund.paymentId, refund.payment.bookingId, refund.amount, candidate.transactionKey, pg);
      return true;
    }
    if (refund.status === 'UNKNOWN') throw new Error(`refund ${refund.id} still UNKNOWN; will re-check`);
    return false;
  }

  private async markDone(refundId: string, paymentId: string, bookingId: string, amount: number, providerTxKey: string | null, raw: unknown) {
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM refunds WHERE id = ${refundId}::uuid FOR UPDATE`;
      if (r[0]?.status === 'DONE') return;
      await tx.refund.update({ where: { id: refundId }, data: { status: 'DONE', providerTxKey, completedAt: new Date(), raw: (raw as any)?.raw ?? null, lastError: null } });
      const sums = await tx.$queryRaw<{ done: number | bigint }[]>`SELECT COALESCE(SUM(amount),0) AS done FROM refunds WHERE payment_id = ${paymentId}::uuid AND status = 'DONE'`;
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      const done = Number(sums[0]?.done ?? 0);
      await tx.payment.update({ where: { id: paymentId }, data: { status: done >= p.amount ? 'CANCELED' : 'PARTIAL_CANCELED' } });
      const b = await tx.booking.update({ where: { id: bookingId }, data: { amountRefunded: { increment: amount } } });
      await this.notifications.enqueue(tx, {
        type: 'REFUND_COMPLETED', bookingId, dedupeKey: `refund-done:${refundId}`,
        target: { userId: b.userId, phone: b.guestPhone, deeplink: `/my/${b.id}` },
        vars: { bookingNo: b.bookingNo, refundAmount: amount },
      });
    });
  }
}

function reasonText(reason: string) {
  switch (reason) {
    case 'WEATHER': return '기상 악화로 출항 취소';
    case 'BUSINESS': return '업체 사정으로 취소';
    case 'REJECTED': return '예약 승인 거절';
    case 'TIMEOUT': return '승인 기한 초과';
    default: return '고객 요청 취소';
  }
}
