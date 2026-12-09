import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, seedFixture, guest, type Harness } from './harness';
import { BookingService } from '../src/booking/booking.service';
import { OwnerBookingService } from '../src/booking/owner-booking.service';
import { PaymentService } from '../src/payment/payment.service';
import { DecisionService } from '../src/booking/decision.service';
import { OutboxService } from '../src/outbox/outbox.service';
import { IdempotencyService } from '../src/common/idempotency/idempotency.service';

let h: Harness;
let bookings: BookingService;
let owner: OwnerBookingService;
let payments: PaymentService;
let decisions: DecisionService;
let outbox: OutboxService;
let idem: IdempotencyService;

beforeAll(async () => {
  h = await startHarness();
  bookings = h.app.get(BookingService);
  owner = h.app.get(OwnerBookingService);
  payments = h.app.get(PaymentService);
  decisions = h.app.get(DecisionService);
  outbox = h.app.get(OutboxService);
  idem = h.app.get(IdempotencyService);
});
afterAll(() => h.stop());

async function paid(scheduleId: string, i: number, key = `fake_ok_d${i}`) {
  const g = guest(500 + i);
  const b = await bookings.hold(g, { scheduleId, partySize: 1 });
  await bookings.submitDetails(g, b.id, { guestName: `고객${i}` });
  const prep = await payments.prepare(b.id, 'WEB');
  const out = await payments.confirm(b.id, { paymentKey: key, orderId: prep.orderId, amount: prep.amount }, 'WEB');
  return { id: b.id, out, amount: prep.amount, g };
}

describe('출항 결정 일괄 처리 (6.5)', () => {
  it('기상 취소: 확정·승인 대기·홀드·결제 확인 중을 한 트랜잭션에서 취소하고 환불·알림을 outbox로 남긴다', async () => {
    const f = await seedFixture(h, { confirmMode: 'APPROVAL', depositMode: 'FULL', depositRate: 100, capacity: 20 });
    const a = await paid(f.scheduleId, 1); // PENDING_APPROVAL
    expect(a.out.status).toBe('PENDING_APPROVAL');
    const b = await paid(f.scheduleId, 2);
    await owner.approve(f.owner, b.id); // CONFIRMED
    const c = await paid(f.scheduleId, 3, 'fake_timeout_d3'); // PAYMENT_PROCESSING
    const d = await bookings.hold(guest(504), { scheduleId: f.scheduleId, partySize: 2 }); // HELD
    const e = await owner.quick(f.owner, { scheduleId: f.scheduleId, guestName: '전화', guestPhone: '+821077779999', partySize: 3, paymentMethod: 'ONSITE' }); // CONFIRMED unpaid

    const preview = await decisions.preview(f.owner, f.scheduleId);
    expect(preview).toMatchObject({ totalBookings: 5, pendingApproval: 1, processingPayments: 1, unpaidHolds: 1, canDepart: false });
    expect(preview.refundTotal).toBe(a.amount + b.amount);

    // 미리보기 뒤 변동 → 버전 불일치 409
    await bookings.hold(guest(505), { scheduleId: f.scheduleId, partySize: 1 });
    await expect(decisions.execute(f.owner, f.scheduleId, { decision: 'CANCEL_WEATHER', expectedVersion: preview.scheduleVersion })).rejects.toMatchObject({ code: 'SCHEDULE_VERSION_CONFLICT' });

    const p2 = await decisions.preview(f.owner, f.scheduleId);
    const dec = await decisions.execute(f.owner, f.scheduleId, { decision: 'CANCEL_WEATHER', expectedVersion: p2.scheduleVersion, note: '풍랑' });
    expect(dec.affected).toBe(6);
    const statuses = await h.prisma.booking.findMany({ where: { scheduleId: f.scheduleId }, select: { id: true, status: true, cancelReason: true } });
    expect(statuses.every((s) => s.status === 'CANCELLED_BUSINESS' && s.cancelReason === 'WEATHER')).toBe(true);
    expect((await h.prisma.fishingSchedule.findUniqueOrThrow({ where: { id: f.scheduleId } })).status).toBe('CANCELLED_WEATHER');

    // 커밋 직후(워커 실행 전)에도 환불·알림 작업이 outbox에 영속되어 있다
    const pendingRefunds = await h.prisma.refund.findMany({ where: { payment: { bookingId: { in: [a.id, b.id] } } } });
    expect(pendingRefunds.map((r) => r.status)).toEqual(['REQUESTED', 'REQUESTED']);
    expect(await h.prisma.outbox.count({ where: { type: 'REFUND_EXECUTE', status: 'PENDING' } })).toBeGreaterThanOrEqual(2);
    expect(await h.prisma.outbox.count({ where: { type: 'NOTIFY', status: 'PENDING', aggregateId: { in: [a.id, b.id, e.id] } } })).toBeGreaterThanOrEqual(3);

    const before = await decisions.result(f.owner, f.scheduleId, dec.operationId);
    expect(before.complete).toBe(false);
    expect(before.allRefundsDone).toBe(false);

    for (let i = 0; i < 6; i++) { await h.prisma.outbox.updateMany({ where: { status: 'PENDING' }, data: { availableAt: new Date() } }); if ((await outbox.processBatch(100)) === 0) break; }

    const after = await decisions.result(f.owner, f.scheduleId, dec.operationId);
    const byId = new Map(after.bookings.map((x) => [x.bookingId, x]));
    expect(byId.get(a.id)!.refund.status).toBe('DONE');
    expect(byId.get(b.id)!.refund.status).toBe('DONE');
    expect(byId.get(e.id)!.refund.status).toBe('NONE'); // 현장 결제 미수납
    expect(byId.get(c.id)!.status).toBe('CANCELLED_BUSINESS');
    // 뒤늦은 승인(c)은 보상 환불로 수렴
    const cBooking = await h.prisma.booking.findUniqueOrThrow({ where: { id: c.id } });
    expect(cBooking.amountPaid).toBe(c.amount);
    expect(cBooking.amountRefunded).toBe(c.amount);
    expect(after.allRefundsDone).toBe(true);
    expect(after.allNotified).toBe(true);
    expect(after.complete).toBe(true);
    // 중복 환불 0건
    const refundCount = await h.prisma.refund.groupBy({ by: ['paymentId'], _count: true });
    expect(refundCount.every((r) => r._count === 1)).toBe(true);
    expect(d.id).toBeDefined();
  });

  it('출항 확정: 승인 대기·결제 확인 중이 있으면 409 DECISION_BLOCKED, 해소 후 CONFIRMED→DEPARTURE_CONFIRMED, 홀드는 EXPIRED', async () => {
    const f = await seedFixture(h, { confirmMode: 'APPROVAL', depositMode: 'FULL', depositRate: 100 });
    const a = await paid(f.scheduleId, 11);
    const hold = await bookings.hold(guest(600), { scheduleId: f.scheduleId, partySize: 1 });
    let p = await decisions.preview(f.owner, f.scheduleId);
    await expect(decisions.execute(f.owner, f.scheduleId, { decision: 'DEPART', expectedVersion: p.scheduleVersion })).rejects.toMatchObject({ code: 'DECISION_BLOCKED' });
    await owner.approve(f.owner, a.id);
    p = await decisions.preview(f.owner, f.scheduleId);
    expect(p.canDepart).toBe(true);
    const dec = await decisions.execute(f.owner, f.scheduleId, { decision: 'DEPART', expectedVersion: p.scheduleVersion });
    expect(dec.results.find((r) => r.bookingId === a.id)).toMatchObject({ from: 'CONFIRMED', to: 'DEPARTURE_CONFIRMED' });
    expect(dec.results.find((r) => r.bookingId === hold.id)).toMatchObject({ from: 'HELD', to: 'EXPIRED' });
    expect((await h.prisma.fishingSchedule.findUniqueOrThrow({ where: { id: f.scheduleId } })).status).toBe('DEPARTURE_CONFIRMED');
    // 출항 확정 뒤 신규 판매 닫힘
    await expect(bookings.hold(guest(601), { scheduleId: f.scheduleId, partySize: 1 })).rejects.toMatchObject({ code: 'SCHEDULE_NOT_OPEN' });
    // 이미 확정된 일정에 반복 실행 → INVALID_TRANSITION
    const p3 = await decisions.preview(f.owner, f.scheduleId);
    await expect(decisions.execute(f.owner, f.scheduleId, { decision: 'DEPART', expectedVersion: p3.scheduleVersion })).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('같은 Idempotency-Key 재실행은 기존 operation을 반환한다', async () => {
    const f = await seedFixture(h);
    await owner.quick(f.owner, { scheduleId: f.scheduleId, guestName: '전화', guestPhone: '+821077778888', partySize: 1, paymentMethod: 'ONSITE' });
    const p = await decisions.preview(f.owner, f.scheduleId);
    const body = { decision: 'CANCEL_BUSINESS' as const, expectedVersion: p.scheduleVersion };
    const scope = { principalScope: `business:${f.businessId}:user:${f.ownerId}`, route: `POST /owner/schedules/${f.scheduleId}/decision`, key: 'dec-1' };
    const r1 = await idem.run(scope, body, () => decisions.execute(f.owner, f.scheduleId, body), 202);
    const r2 = await idem.run(scope, body, () => decisions.execute(f.owner, f.scheduleId, body), 202);
    expect((r2.body as any).operationId).toBe((r1.body as any).operationId);
    await expect(idem.run(scope, { ...body, note: 'x' }, () => decisions.execute(f.owner, f.scheduleId, body), 202)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(await h.prisma.scheduleDecisionRecord.count({ where: { scheduleId: f.scheduleId } })).toBe(1);
  });
});
