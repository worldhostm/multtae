import { toKstDateString } from '@multtae/shared';
import type { Booking, BookingEvent, BookingPassenger, FishingSchedule, Payment, Product, Refund } from '@prisma/client';

type Full = Booking & {
  schedule?: FishingSchedule & { product?: Pick<Product, 'id' | 'name' | 'departTime' | 'returnTime' | 'species'> };
  passengers?: BookingPassenger[];
  events?: BookingEvent[];
  payments?: (Payment & { refunds?: Refund[] })[];
  business?: { id: string; name: string; slug: string; phone: string; meetingPoint: unknown };
};

/** 고객·사장님 공용 예약 응답. 개인정보는 호출자가 권한에 맞게 가린다. */
export function bookingView(b: Full, opts: { includeEvents?: boolean; maskPhone?: boolean } = {}) {
  const payments = b.payments ?? [];
  const refunds = payments.flatMap((p) => p.refunds ?? []);
  return {
    id: b.id,
    bookingNo: b.bookingNo,
    businessId: b.businessId,
    business: b.business ? { id: b.business.id, name: b.business.name, slug: b.business.slug, phone: b.business.phone, meetingPoint: b.business.meetingPoint } : undefined,
    scheduleId: b.scheduleId,
    schedule: b.schedule
      ? { id: b.schedule.id, date: toKstDateString(b.schedule.date), departAt: b.schedule.departAt, returnAt: b.schedule.returnAt, status: b.schedule.status, productName: b.schedule.product?.name, species: b.schedule.product?.species }
      : undefined,
    status: b.status,
    source: b.source,
    guestName: b.guestName,
    guestPhone: opts.maskPhone ? maskPhone(b.guestPhone) : b.guestPhone,
    partySize: b.partySize,
    holdExpiresAt: b.holdExpiresAt,
    approvalExpiresAt: b.approvalExpiresAt,
    version: b.version,
    confirmMode: b.confirmModeSnapshot,
    paymentMethod: b.paymentMethod,
    amounts: { pricePerPerson: b.pricePerPerson, total: b.amountTotal, deposit: b.amountDeposit, paid: b.amountPaid, refunded: b.amountRefunded, onsite: b.amountOnsite, paidOnsite: b.amountPaidOnsite },
    policy: { version: b.policyVersion, rules: (b.policySnapshot as any)?.rules ?? b.policySnapshot },
    requestNote: b.requestNote,
    cancel: b.cancelledAt ? { reason: b.cancelReason, note: b.cancelNote, at: b.cancelledAt } : null,
    confirmedAt: b.confirmedAt,
    createdAt: b.createdAt,
    passengers: b.passengers?.map((p) => ({ id: p.id, name: p.name, phone: opts.maskPhone ? (p.phone ? maskPhone(p.phone) : null) : p.phone, isLeader: p.isLeader, boardedAt: p.boardedAt, version: p.version })),
    payments: payments.map((p) => ({ id: p.id, orderId: p.orderId, status: p.status, amount: p.amount, method: p.method, approvedAt: p.approvedAt })),
    refunds: refunds.map((r) => ({ id: r.id, amount: r.amount, status: r.status, reason: r.reason, completedAt: r.completedAt })),
    events: opts.includeEvents ? b.events?.map((e) => ({ from: e.fromStatus, to: e.toStatus, actorType: e.actorType, reason: e.reason, at: e.createdAt })) : undefined,
  };
}

export function maskPhone(p: string) {
  return p.length > 6 ? `${p.slice(0, p.length - 6)}**${p.slice(-4, -2)}**` : '***';
}
