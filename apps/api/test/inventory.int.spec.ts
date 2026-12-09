import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, seedFixture, guest, type Harness, type Fixture } from './harness';
import { BookingService } from '../src/booking/booking.service';
import { OwnerBookingService } from '../src/booking/owner-booking.service';
import { ProductService } from '../src/catalog/product.service';
import { JobsService } from '../src/jobs/jobs.service';
import { InventoryService } from '../src/inventory/inventory.service';
import { DomainError } from '../src/common/errors/domain.error';

let h: Harness;
let bookings: BookingService;
let owner: OwnerBookingService;
let products: ProductService;
let jobs: JobsService;
let inventory: InventoryService;

beforeAll(async () => {
  h = await startHarness();
  bookings = h.app.get(BookingService);
  owner = h.app.get(OwnerBookingService);
  products = h.app.get(ProductService);
  jobs = h.app.get(JobsService);
  inventory = h.app.get(InventoryService);
});
afterAll(() => h.stop());

async function reserved(scheduleId: string) {
  return (await inventory.remainingForSchedules([scheduleId])).get(scheduleId) ?? 0;
}

describe('재고 동시성 (12장)', () => {
  it('정원 10명에 동시 50건 홀드 → 점유 합계 ≤ 10, 초과 0건', async () => {
    const f = await seedFixture(h, { capacity: 10 });
    const results = await Promise.allSettled(Array.from({ length: 50 }, (_, i) => bookings.hold(guest(i), { scheduleId: f.scheduleId, partySize: 1 + (i % 3) })));
    const ok = results.filter((r) => r.status === 'fulfilled');
    const conflicts = results.filter((r) => r.status === 'rejected' && (r.reason as DomainError).code === 'SEAT_CONFLICT');
    const other = results.filter((r) => r.status === 'rejected' && (r.reason as DomainError).code !== 'SEAT_CONFLICT');
    expect(other, other.map((r: any) => r.reason?.message).join(',')).toHaveLength(0);
    expect(ok.length + conflicts.length).toBe(50);
    expect(await reserved(f.scheduleId)).toBeLessThanOrEqual(10);
    const held = await h.prisma.booking.aggregate({ where: { scheduleId: f.scheduleId, status: 'HELD' }, _sum: { partySize: true } });
    expect(held._sum.partySize ?? 0).toBeLessThanOrEqual(10);
    expect(held._sum.partySize ?? 0).toBeGreaterThanOrEqual(8); // 1~3명 요청이라 최대 2석 빈 채 마감 가능
  });

  it('전화 예약·웹 홀드 경합에도 초과 0건, 충돌 응답에 remaining 포함', async () => {
    const f = await seedFixture(h, { capacity: 6 });
    const tasks = [
      ...Array.from({ length: 10 }, (_, i) => bookings.hold(guest(100 + i), { scheduleId: f.scheduleId, partySize: 2 })),
      ...Array.from({ length: 10 }, (_, i) => owner.quick(f.owner, { scheduleId: f.scheduleId, guestName: `전화${i}`, guestPhone: `+8210770000${String(i).padStart(2, '0')}`, partySize: 2, paymentMethod: 'ONSITE' })),
    ];
    const results = await Promise.allSettled(tasks);
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    for (const r of rejected) {
      expect((r.reason as DomainError).code).toBe('SEAT_CONFLICT');
      expect((r.reason as DomainError).details?.remaining).toBeDefined();
    }
    expect(await reserved(f.scheduleId)).toBe(6);
  });

  it('만료된 HELD는 크론 없이도 재고에서 제외된다', async () => {
    const f = await seedFixture(h, { capacity: 2 });
    const b = await bookings.hold(guest(200), { scheduleId: f.scheduleId, partySize: 2 });
    await expect(bookings.hold(guest(201), { scheduleId: f.scheduleId, partySize: 1 })).rejects.toMatchObject({ code: 'SEAT_CONFLICT' });
    await h.prisma.booking.update({ where: { id: b.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const b2 = await bookings.hold(guest(201), { scheduleId: f.scheduleId, partySize: 2 });
    expect(b2.status).toBe('HELD');
    // 크론은 상태 정리만 수행
    await jobs.expireHoldsNow();
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('EXPIRED');
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: b2.id } })).status).toBe('HELD');
  });

  it('PAYMENT_PROCESSING은 홀드 만료 시각이 지나도 해제되지 않는다', async () => {
    const f = await seedFixture(h, { capacity: 1 });
    const b = await bookings.hold(guest(300), { scheduleId: f.scheduleId, partySize: 1 });
    await h.prisma.booking.update({ where: { id: b.id }, data: { status: 'PAYMENT_PROCESSING', holdExpiresAt: new Date(Date.now() - 60_000) } });
    await expect(bookings.hold(guest(301), { scheduleId: f.scheduleId, partySize: 1 })).rejects.toMatchObject({ code: 'SEAT_CONFLICT' });
    await jobs.expireHoldsNow();
    expect((await h.prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('PAYMENT_PROCESSING');
  });

  it('정원 축소는 실제 점유보다 작으면 거절, 활성 예약 있는 휴항은 출항 결정 흐름으로', async () => {
    const f = await seedFixture(h, { capacity: 10 });
    await owner.quick(f.owner, { scheduleId: f.scheduleId, guestName: '김', guestPhone: '+821077770001', partySize: 4, paymentMethod: 'ONSITE' });
    const s = await h.prisma.fishingSchedule.findUniqueOrThrow({ where: { id: f.scheduleId } });
    const date = s.date.toISOString().slice(0, 10);
    const r1 = await products.bulk(f.owner, { productId: f.productId, dates: [date], action: 'SET_CAPACITY', capacity: 3 });
    expect(r1.results[0]).toMatchObject({ ok: false, reason: 'CAPACITY_BELOW_RESERVED' });
    const r2 = await products.bulk(f.owner, { productId: f.productId, dates: [date], action: 'SET_CAPACITY', capacity: 4 });
    expect(r2.results[0]!.ok).toBe(true);
    const r3 = await products.bulk(f.owner, { productId: f.productId, dates: [date], action: 'SUSPEND' });
    expect(r3.results[0]).toMatchObject({ ok: false, reason: 'HAS_ACTIVE_BOOKINGS_USE_DECISION' });
  });

  it('인원 증가 변경은 현재 예약을 제외한 합계로 재검사한다', async () => {
    const f = await seedFixture(h, { capacity: 5 });
    const a = await owner.quick(f.owner, { scheduleId: f.scheduleId, guestName: 'A', guestPhone: '+821077770011', partySize: 3, paymentMethod: 'ONSITE' });
    await owner.quick(f.owner, { scheduleId: f.scheduleId, guestName: 'B', guestPhone: '+821077770012', partySize: 1, paymentMethod: 'ONSITE' });
    const grown = await owner.patch(f.owner, a.id, { expectedVersion: a.version, partySize: 4 });
    expect(grown.partySize).toBe(4);
    await expect(owner.patch(f.owner, a.id, { expectedVersion: grown.version, partySize: 5 })).rejects.toMatchObject({ code: 'SEAT_CONFLICT' });
    await expect(owner.patch(f.owner, a.id, { expectedVersion: 1, partySize: 2 })).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('반복 일정 생성은 중복을 건너뛰고 같은 선박의 시간 중첩을 거절한다', async () => {
    const f = await seedFixture(h);
    const p = await h.prisma.product.findUniqueOrThrow({ where: { id: f.productId } });
    const date = '2027-03-10';
    const r1 = await products.createSchedule(p, date, 10, 50_000);
    const r2 = await products.createSchedule(p, date, 10, 50_000);
    expect(r1.created).toBe(true);
    expect(r2.created).toBe(false);
    const p2 = await h.prisma.product.create({ data: { businessId: f.businessId, name: '겹침', vesselId: p.vesselId, departTime: '06:00', returnTime: '10:00', defaultCapacity: 5, pricePerPerson: 10_000 } });
    const r3 = await products.createSchedule(p2, date, 5, 10_000);
    expect(r3).toMatchObject({ created: false, reason: 'VESSEL_TIME_OVERLAP' });
  });
});
