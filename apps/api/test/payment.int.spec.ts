import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, seedFixture, guest, type Harness } from './harness';
import { BookingService } from '../src/booking/booking.service';
import { PaymentService } from '../src/payment/payment.service';
import { RefundService } from '../src/payment/refund.service';
import { OutboxService } from '../src/outbox/outbox.service';
import { DecisionService } from '../src/booking/decision.service';
import { IdempotencyService } from '../src/common/idempotency/idempotency.service';
import { JobsService } from '../src/jobs/jobs.service';
import type { Principal } from '../src/auth/principal';

let h: Harness;
let bookings: BookingService;
let payments: PaymentService;
let refunds: RefundService;
let outbox: OutboxService;
let decisions: DecisionService;
let idem: IdempotencyService;
let jobs: JobsService;

beforeAll(async () => {
  h = await startHarness();
  bookings = h.app.get(BookingService);
  payments = h.app.get(PaymentService);
  refunds = h.app.get(RefundService);
  outbox = h.app.get(OutboxService);
  decisions = h.app.get(DecisionService);
  idem = h.app.get(IdempotencyService);
  jobs = h.app.get(JobsService);
});
afterAll(() => h.stop());

async function drainOutbox(rounds = 5) {
  for (let i = 0; i < rounds; i++) {
    await h.prisma.outbox.updateMany({ where: { status: 'PENDING' }, data: { availableAt: new Date() } });
    const n = await outbox.processBatch(100);
    if (n === 0) break;
  }
}

async function readyToPay(p: Principal, scheduleId: string, party = 1) {
  const b = await bookings.hold(p, { scheduleId, partySize: party });
  await bookings.submitDetails(p, b.id, { guestName: '고객' });
  const prep = await payments.prepare(b.id, 'WEB');
  return { bookingId: b.id, orderId: prep.orderId, amount: prep.amount };
}

describe('결제 승인·환불 장애 복구 (6.9)', () => {
  it('승인 성공 → CONFIRMED, 금액 기록, 같은 orderId 재승인은 현재 상태 반환', async () => {
    const f = await seedFixture(h);
    const r = await readyToPay(guest(1), f.scheduleId, 2);
    expect(r.amount).toBe(30_000); // 50,000 × 2 × 30%
    const out = await payments.confirm(r.bookingId, { paymentKey: 'fake_ok_1', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(out.status).toBe('CONFIRMED');
    const again = await payments.confirm(r.bookingId, { paymentKey: 'fake_ok_1', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(again.status).toBe('CONFIRMED');
    const b = await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } });
    expect(b.amountPaid).toBe(30_000);
    expect(await h.prisma.payment.count({ where: { bookingId: r.bookingId, status: 'DONE' } })).toBe(1);
  });

  it('금액 불일치는 400, 승인 거절은 PENDING_PAYMENT로 되돌리고 재시도 가능', async () => {
    const f = await seedFixture(h);
    const r = await readyToPay(guest(2), f.scheduleId);
    await expect(payments.confirm(r.bookingId, { paymentKey: 'fake_ok_x', orderId: r.orderId, amount: r.amount - 1 }, 'WEB')).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH' });
    const rej = await payments.confirm(r.bookingId, { paymentKey: 'fake_reject_1', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(rej.status).toBe('FAILED');
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } })).status).toBe('PENDING_PAYMENT');
    const prep2 = await payments.prepare(r.bookingId, 'WEB');
    expect(prep2.orderId).not.toBe(r.orderId); // 실패 주문은 재사용하지 않음
    const ok = await payments.confirm(r.bookingId, { paymentKey: 'fake_ok_2', orderId: prep2.orderId, amount: prep2.amount }, 'WEB');
    expect(ok.status).toBe('CONFIRMED');
  });

  it('PG 성공 후 응답 유실 → PAYMENT_PROCESSING 유지·고객 취소 409 → 재조회로 CONFIRMED 수렴, 이중 승인 없음', async () => {
    const f = await seedFixture(h);
    const g = guest(3);
    const r = await readyToPay(g, f.scheduleId);
    const out = await payments.confirm(r.bookingId, { paymentKey: 'fake_timeout_1', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(out.status).toBe('PROCESSING');
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } })).status).toBe('PAYMENT_PROCESSING');
    await expect(bookings.cancel(g, r.bookingId, {})).rejects.toMatchObject({ code: 'PAYMENT_PROCESSING' });
    // 클라이언트 반복 요청은 같은 시도 반환
    const repeat = await payments.confirm(r.bookingId, { paymentKey: 'fake_timeout_1', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(repeat.status).toBe('PROCESSING');
    await drainOutbox();
    const b = await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } });
    expect(b.status).toBe('CONFIRMED');
    expect(b.amountPaid).toBe(r.amount);
    expect(await h.prisma.paymentAttempt.count({ where: { payment: { bookingId: r.bookingId }, status: 'SUCCEEDED' } })).toBe(1);
  });

  it('응답 유실 + 실제 미승인 → 조회로 미승인 확정 → 홀드 유효면 PENDING_PAYMENT', async () => {
    const f = await seedFixture(h);
    const r = await readyToPay(guest(4), f.scheduleId);
    const out = await payments.confirm(r.bookingId, { paymentKey: 'fake_timeout_fail_1', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(out.status).toBe('PROCESSING');
    // NOT_FOUND 는 2분 뒤에만 미승인으로 판정 → 시도 시각을 과거로
    await h.prisma.paymentAttempt.updateMany({ where: { payment: { orderId: r.orderId } }, data: { requestedAt: new Date(Date.now() - 3 * 60_000) } });
    await drainOutbox();
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } })).status).toBe('PENDING_PAYMENT');
  });

  it('일정 취소 뒤 뒤늦은 승인 → 예약은 되살리지 않고 전액 보상 환불 등록', async () => {
    const f = await seedFixture(h);
    const r = await readyToPay(guest(5), f.scheduleId);
    const out = await payments.confirm(r.bookingId, { paymentKey: 'fake_timeout_2', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(out.status).toBe('PROCESSING');
    const preview = await decisions.preview(f.owner, f.scheduleId);
    expect(preview.processingPayments).toBe(1);
    const dec = await decisions.execute(f.owner, f.scheduleId, { decision: 'CANCEL_WEATHER', expectedVersion: preview.scheduleVersion });
    expect(dec.results.find((x) => x.bookingId === r.bookingId)).toMatchObject({ from: 'PAYMENT_PROCESSING', to: 'CANCELLED_BUSINESS', refundRegistered: 0 });
    await drainOutbox(); // reconcile → late approval → compensating refund → refund execute
    const b = await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId }, include: { payments: { include: { refunds: true } } } });
    expect(b.status).toBe('CANCELLED_BUSINESS');
    expect(b.amountPaid).toBe(r.amount);
    const rf = b.payments.flatMap((p) => p.refunds);
    expect(rf).toHaveLength(1);
    expect(rf[0]).toMatchObject({ amount: r.amount, status: 'DONE' });
    expect(b.amountRefunded).toBe(r.amount);
  });

  it('동일 취소 동시 요청: 멱등 키 재생은 원결과, 다른 키는 INVALID_TRANSITION, 환불은 1건', async () => {
    const f = await seedFixture(h, { depositMode: 'FULL', depositRate: 100 });
    const g = guest(6);
    const r = await readyToPay(g, f.scheduleId, 1);
    await payments.confirm(r.bookingId, { paymentKey: 'fake_ok_6', orderId: r.orderId, amount: r.amount }, 'WEB');
    const scope = { principalScope: `guest:${g.phone}`, route: `POST /bookings/${r.bookingId}/cancel`, key: 'k1' };
    const results = await Promise.allSettled([
      idem.run(scope, {}, () => bookings.cancel(g, r.bookingId, {}), 200),
      idem.run(scope, {}, () => bookings.cancel(g, r.bookingId, {}), 200),
      idem.run({ ...scope, key: 'k2' }, {}, () => bookings.cancel(g, r.bookingId, {}), 200),
    ]);
    const codes = results.map((x) => (x.status === 'fulfilled' ? 'OK' : (x.reason as any).code));
    expect(codes.filter((c) => c === 'OK').length).toBeGreaterThanOrEqual(1);
    expect(codes.every((c) => ['OK', 'IDEMPOTENCY_IN_PROGRESS', 'INVALID_TRANSITION'].includes(c))).toBe(true);
    const replay = await idem.run(scope, {}, () => bookings.cancel(g, r.bookingId, {}), 200);
    expect((replay.body as any).status).toBe('CANCELLED_CUSTOMER');
    await drainOutbox();
    const rf = await h.prisma.refund.findMany({ where: { payment: { bookingId: r.bookingId } } });
    expect(rf).toHaveLength(1);
    expect(rf[0]!.amount).toBe(35_000); // 5일 전 → days_before 3 규칙 70% → floor(50,000×0.7)
  });

  it('환불 취소 요청 응답 유실 → UNKNOWN → PG 취소 이력 조회로 DONE 1건', async () => {
    const f = await seedFixture(h, { depositMode: 'FULL', depositRate: 100 });
    const g = guest(7);
    const r = await readyToPay(g, f.scheduleId, 1);
    await payments.confirm(r.bookingId, { paymentKey: 'fake_cancel_timeout_7', orderId: r.orderId, amount: r.amount }, 'WEB');
    await bookings.cancel(g, r.bookingId, {});
    await outbox.processBatch(100); // 첫 실행: 타임아웃 → UNKNOWN → 즉시 조회 시도
    await drainOutbox();
    const rf = await h.prisma.refund.findMany({ where: { payment: { bookingId: r.bookingId } } });
    expect(rf).toHaveLength(1);
    expect(rf[0]!.status).toBe('DONE');
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } })).amountRefunded).toBe(rf[0]!.amount);
  });

  it('승인 대기: 결제 성공 → PENDING_APPROVAL, 기한 초과 자동 거절과 승인 경합은 한 전이만 성공', async () => {
    const f = await seedFixture(h, { confirmMode: 'APPROVAL', depositMode: 'FULL', depositRate: 100 });
    const r = await readyToPay(guest(8), f.scheduleId);
    const out = await payments.confirm(r.bookingId, { paymentKey: 'fake_ok_8', orderId: r.orderId, amount: r.amount }, 'WEB');
    expect(out.status).toBe('PENDING_APPROVAL');
    expect(await h.prisma.scheduledNotification.count({ where: { dedupeKey: { in: [`approval-reminder:${r.bookingId}`, `approval-timeout:${r.bookingId}`] } } })).toBe(2);
    await h.prisma.booking.update({ where: { id: r.bookingId }, data: { approvalExpiresAt: new Date(Date.now() - 1000) } });
    const ownerSvc = h.app.get((await import('../src/booking/owner-booking.service')).OwnerBookingService);
    const results = await Promise.allSettled([jobs.autoReject(r.bookingId), ownerSvc.approve(f.owner, r.bookingId)]);
    const b = await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } });
    expect(['CANCELLED_BUSINESS', 'CONFIRMED']).toContain(b.status);
    const transitions = await h.prisma.bookingEvent.count({ where: { bookingId: r.bookingId, fromStatus: 'PENDING_APPROVAL' } });
    expect(transitions).toBe(1);
    expect(results.length).toBe(2);
  });

  it('웹훅 중복·역순: 같은 이벤트 키는 inbox 1건, 처리는 PG 조회 기준', async () => {
    const f = await seedFixture(h);
    const r = await readyToPay(guest(9), f.scheduleId);
    const body = Buffer.from(JSON.stringify({ eventType: 'PAYMENT_STATUS_CHANGED', createdAt: '2026-12-09T00:00:00.000000', data: { orderId: r.orderId, status: 'DONE' } }));
    const a = await payments.receiveWebhook(body, {});
    const b = await payments.receiveWebhook(body, {});
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    expect(await h.prisma.webhookInbox.count()).toBe(1);
    // PG에는 승인 기록이 없으므로(READY 상태) 대사는 상태를 바꾸지 않음
    await drainOutbox();
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: r.bookingId } })).status).toBe('PENDING_PAYMENT');
  });

  it('취소 예약의 미등록 환불을 대사가 보충한다 (6.9-7)', async () => {
    const f = await seedFixture(h, { depositMode: 'FULL', depositRate: 100 });
    const r = await readyToPay(guest(10), f.scheduleId);
    await payments.confirm(r.bookingId, { paymentKey: 'fake_ok_10', orderId: r.orderId, amount: r.amount }, 'WEB');
    // 환불 등록 없이 취소된 비정상 상태를 흉내
    await h.prisma.booking.update({ where: { id: r.bookingId }, data: { status: 'CANCELLED_BUSINESS', cancelReason: 'BUSINESS', cancelledAt: new Date() } });
    await payments.sweepUnresolved();
    expect(await h.prisma.refund.count({ where: { payment: { bookingId: r.bookingId } } })).toBe(1);
    expect(refunds).toBeDefined();
  });
});
