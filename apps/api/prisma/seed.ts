/**
 * 12장 합성 데이터: 업체 3곳·선박 3대·출조 상품 6개·60일 일정·예약 100건·정책 2종.
 * 실제 고객 정보는 쓰지 않는다. local/test 전용.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const KST = '+09:00';

function kst(date: string, time: string) {
  return new Date(`${date}T${time}:00${KST}`);
}
function dateStr(d: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function addDays(s: string, n: number) {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
let seq = 1;
const bookingNo = (date: string) => `MT-${date.slice(2).replace(/-/g, '')}-${String(seq++).padStart(4, '0')}`;

async function main() {
  if (process.env.APP_ENV === 'production') throw new Error('seed is not allowed in production');
  await prisma.$transaction([
    prisma.bookingEvent.deleteMany(), prisma.refund.deleteMany(), prisma.paymentAttempt.deleteMany(), prisma.paymentLink.deleteMany(), prisma.payment.deleteMany(),
    prisma.bookingPassenger.deleteMany(), prisma.booking.deleteMany(), prisma.scheduleDecisionRecord.deleteMany(), prisma.fishingSchedule.deleteMany(), prisma.productRecurrence.deleteMany(),
    prisma.product.deleteMany(), prisma.vessel.deleteMany(), prisma.cancellationPolicy.deleteMany(), prisma.businessMember.deleteMany(), prisma.business.deleteMany(),
    prisma.notificationLog.deleteMany(), prisma.notification.deleteMany(), prisma.scheduledNotification.deleteMany(), prisma.outbox.deleteMany(), prisma.webhookInbox.deleteMany(),
    prisma.idempotencyRequest.deleteMany(), prisma.refreshToken.deleteMany(), prisma.pushSubscription.deleteMany(), prisma.consentRecord.deleteMany(), prisma.auditLog.deleteMany(), prisma.user.deleteMany(),
  ]);

  const admin = await prisma.user.create({ data: { phone: '+821000000000', name: '운영자', platformRole: 'ADMIN', phoneVerifiedAt: new Date() } });
  const owners = await Promise.all([1, 2, 3].map((i) => prisma.user.create({ data: { phone: `+8210111100${i}0`, name: `사장님${i}`, phoneVerifiedAt: new Date() } })));
  const staff = await prisma.user.create({ data: { phone: '+821011110099', name: '직원A', phoneVerifiedAt: new Date() } });
  const customers = await Promise.all(Array.from({ length: 20 }, (_, i) => prisma.user.create({ data: { phone: `+8210222200${String(i).padStart(2, '0')}`, name: `고객${i + 1}`, phoneVerifiedAt: new Date() } })));

  const bizDefs = [
    { name: '태안 바다호', slug: 'taean-badaho', port: '안흥항', lat: 36.68, lng: 126.14, confirmMode: 'INSTANT' as const, depositMode: 'DEPOSIT_RATE' as const, depositRate: 30 },
    { name: '보령 참돔호', slug: 'boryeong-chamdom', port: '오천항', lat: 36.43, lng: 126.52, confirmMode: 'APPROVAL' as const, depositMode: 'FULL' as const, depositRate: 100 },
    { name: '신진도 우럭호', slug: 'sinjindo-urok', port: '신진항', lat: 36.67, lng: 126.13, confirmMode: 'INSTANT' as const, depositMode: 'DEPOSIT_RATE' as const, depositRate: 50 },
  ];
  const today = dateStr(new Date());
  const species = [['우럭', '광어'], ['참돔', '감성돔'], ['갑오징어', '쭈갑'], ['주꾸미'], ['농어'], ['우럭', '놀래미']];
  let productIdx = 0;
  const allSchedules: { id: string; businessId: string; productId: string; date: string; price: number; capacity: number; confirmMode: 'INSTANT' | 'APPROVAL'; depositRate: number; departAt: Date }[] = [];

  for (const [i, def] of bizDefs.entries()) {
    const owner = owners[i]!;
    const b = await prisma.business.create({
      data: {
        name: def.name, slug: def.slug, types: ['FISHING_BOAT'], status: 'ACTIVE', phone: owner.phone, portName: def.port, address: `충남 ${def.port} 인근`, lat: def.lat, lng: def.lng,
        meetingPoint: { name: `${def.port} 물양장`, note: '출항 30분 전 집결' }, confirmMode: def.confirmMode, depositMode: def.depositMode, depositRate: def.depositRate, bizRegNo: `123-45-6789${i}`,
        description: `${def.port}에서 출항하는 선상낚시 업체입니다. 초보자 환영, 장비 대여 가능.`, approvedAt: new Date(), submittedAt: new Date(),
        members: { create: [{ userId: owner.id, role: 'OWNER' }, ...(i === 0 ? [{ userId: staff.id, role: 'STAFF' as const }] : [])] },
      },
    });
    const policyA = await prisma.cancellationPolicy.create({ data: { businessId: b.id, name: '기본 환불 규정', isDefault: true, rules: [{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 70 }, { days_before: 1, refund_pct: 30 }, { days_before: 0, refund_pct: 0 }] } });
    const policyB = await prisma.cancellationPolicy.create({ data: { businessId: b.id, name: '성수기 규정', rules: [{ days_before: 10, refund_pct: 100 }, { days_before: 5, refund_pct: 50 }, { days_before: 0, refund_pct: 0 }] } });
    await prisma.business.update({ where: { id: b.id }, data: { defaultPolicyId: policyA.id } });
    const vessel = await prisma.vessel.create({ data: { businessId: b.id, name: `${def.name.split(' ')[1]} 1호`, capacity: 12, registrationNo: `CN-${1000 + i}` } });

    for (let k = 0; k < 2; k++) {
      const depart = k === 0 ? '05:00' : '13:00';
      const ret = k === 0 ? '12:00' : '19:00';
      const price = 60_000 + productIdx * 5_000;
      const p = await prisma.product.create({
        data: {
          businessId: b.id, name: `${k === 0 ? '오전' : '오후'} ${species[productIdx]![0]} 출조`, description: `${species[productIdx]!.join('·')} 대상 ${k === 0 ? '새벽' : '오후'} 출조`, vesselId: vessel.id,
          species: species[productIdx]!, departTime: depart, returnTime: ret, defaultCapacity: 12, pricePerPerson: price, includes: ['미끼', '채비', '구명조끼'], policyId: k === 1 ? policyB.id : null,
          recurrences: { create: { weekdays: k === 0 ? [0, 1, 2, 3, 4, 5, 6] : [0, 3, 5, 6], startDate: new Date(today) } },
        },
      });
      productIdx++;
      for (let d = -5; d <= 60; d++) {
        const date = addDays(today, d);
        const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
        if (k === 1 && ![0, 3, 5, 6].includes(wd)) continue;
        const departAt = kst(date, depart);
        const s = await prisma.fishingSchedule.create({
          data: { productId: p.id, businessId: b.id, date: new Date(date), departAt, returnAt: kst(date, ret), bookingClosesAt: new Date(departAt.getTime() - 60 * 60_000), capacity: 12, pricePerPerson: price, status: d < 0 ? 'DONE' : 'OPEN' },
        });
        allSchedules.push({ id: s.id, businessId: b.id, productId: p.id, date, price, capacity: 12, confirmMode: def.confirmMode, depositRate: def.depositMode === 'FULL' ? 100 : def.depositRate, departAt });
      }
    }
  }

  // 예약 100건: 과거 완료 20 + 미래 확정(전화·웹) 60 + 승인 대기 10 + 취소 10
  const future = allSchedules.filter((s) => s.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 80);
  const past = allSchedules.filter((s) => s.date < today);
  const policyRules = [{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 70 }, { days_before: 1, refund_pct: 30 }, { days_before: 0, refund_pct: 0 }];
  let n = 0;
  const mk = async (s: typeof allSchedules[number], status: 'CONFIRMED' | 'COMPLETED' | 'PENDING_APPROVAL' | 'CANCELLED_CUSTOMER', source: 'WEB' | 'PHONE', idx: number) => {
    const c = customers[idx % customers.length]!;
    const partySize = 1 + (idx % 4);
    const total = s.price * partySize;
    const deposit = source === 'PHONE' ? 0 : Math.floor((total * s.depositRate) / 100);
    const paid = source === 'PHONE' ? 0 : deposit;
    const b = await prisma.booking.create({
      data: {
        bookingNo: bookingNo(s.date), businessId: s.businessId, scheduleId: s.id, userId: source === 'WEB' ? c.id : null, guestName: c.name, guestPhone: c.phone, partySize, status, source,
        confirmModeSnapshot: s.confirmMode, pricePerPerson: s.price, amountTotal: total, amountDeposit: deposit, amountPaid: paid, amountOnsite: total - deposit,
        amountRefunded: status === 'CANCELLED_CUSTOMER' ? Math.floor(paid * 0.7) : 0, paymentMethod: source === 'PHONE' ? 'ONSITE' : 'PG', policyVersion: 1, policySnapshot: { name: '기본 환불 규정', rules: policyRules },
        approvalExpiresAt: status === 'PENDING_APPROVAL' ? new Date(Date.now() + 3 * 3_600_000) : null, confirmedAt: status === 'CONFIRMED' || status === 'COMPLETED' ? new Date() : null,
        cancelReason: status === 'CANCELLED_CUSTOMER' ? 'CUSTOMER' : null, cancelledAt: status === 'CANCELLED_CUSTOMER' ? new Date() : null,
        passengers: { create: Array.from({ length: partySize }, (_, i) => ({ name: i === 0 ? c.name! : `동행${i}`, phone: i === 0 ? c.phone : null, isLeader: i === 0 })) },
        events: { create: { fromStatus: null, toStatus: status, actorType: source === 'PHONE' ? 'OWNER' : 'CUSTOMER', reason: 'seed' } },
      },
    });
    if (paid > 0) {
      const pay = await prisma.payment.create({ data: { bookingId: b.id, provider: 'FAKE', orderId: `${b.bookingNo}-seed`, paymentKey: `fake_ok_seed_${b.id.slice(0, 8)}`, amount: paid, status: status === 'CANCELLED_CUSTOMER' ? 'PARTIAL_CANCELED' : 'DONE', approvedAt: new Date(), method: '카드' } });
      if (status === 'CANCELLED_CUSTOMER') await prisma.refund.create({ data: { paymentId: pay.id, operationId: `refund:seed:${b.id}`, amount: Math.floor(paid * 0.7), reason: 'CUSTOMER', status: 'DONE', completedAt: new Date(), providerTxKey: 'fake_tx_seed' } });
    }
    n++;
  };
  for (let i = 0; i < 20; i++) await mk(past[i % past.length]!, 'COMPLETED', i % 2 ? 'PHONE' : 'WEB', i);
  for (let i = 0; i < 60; i++) await mk(future[i % future.length]!, 'CONFIRMED', i % 3 === 0 ? 'PHONE' : 'WEB', i);
  const approvalSchedules = future.filter((s) => s.confirmMode === 'APPROVAL');
  for (let i = 0; i < 10; i++) await mk(approvalSchedules[i % approvalSchedules.length]!, 'PENDING_APPROVAL', 'WEB', i + 7);
  for (let i = 0; i < 10; i++) await mk(future[(i * 5) % future.length]!, 'CANCELLED_CUSTOMER', 'WEB', i + 3);

  console.log(`seeded: admin ${admin.phone}, owners ${owners.map((o) => o.phone).join(', ')}, staff ${staff.phone}`);
  console.log(`businesses ${bizDefs.map((b) => b.slug).join(', ')} · schedules ${allSchedules.length} · bookings ${n}`);
  console.log('OTP(local) = 000000');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
