import { Injectable } from '@nestjs/common';
import { canTransition, nextStatus, type ActorType, type BookingStatus, type TransitionEvent } from '@multtae/shared';
import type { Booking, Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import { DomainError } from '../../common/errors/domain.error';

export interface TransitionActor {
  type: ActorType;
  id?: string | null;
}

export interface LockedBooking extends Booking {}

/**
 * 6.1: 전이표(shared) + 서버 권한 검증. 상태 변경·version·booking_events 를 같은 트랜잭션에서 기록한다.
 * 호출 전 일정 → 예약 순서로 잠금을 얻어야 한다.
 */
@Injectable()
export class BookingTransitionService {
  async lockBooking(tx: Tx, bookingId: string): Promise<LockedBooking> {
    const rows = await tx.$queryRaw<any[]>`SELECT * FROM bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
    const r = rows[0];
    if (!r) throw new DomainError('NOT_FOUND', '예약을 찾을 수 없어요');
    return mapRow(r);
  }

  /** 일정 잠금 후 해당 일정의 활성 예약을 id 순으로 잠근다 (6.5 일괄 처리) */
  async lockActiveBookingsOfSchedule(tx: Tx, scheduleId: string): Promise<LockedBooking[]> {
    const rows = await tx.$queryRaw<any[]>`SELECT * FROM bookings WHERE schedule_id = ${scheduleId}::uuid
      AND status IN ('HELD','PENDING_PAYMENT','PAYMENT_PROCESSING','PENDING_APPROVAL','CONFIRMED','DEPARTURE_CONFIRMED') ORDER BY id FOR UPDATE`;
    return rows.map(mapRow);
  }

  assertCan(b: { status: BookingStatus }, event: TransitionEvent, actor: TransitionActor) {
    if (!canTransition(b.status, event, actor.type)) {
      throw new DomainError('INVALID_TRANSITION', '지금 상태에서는 할 수 없는 작업이에요', { from: b.status, event });
    }
  }

  async apply(
    tx: Tx,
    b: LockedBooking,
    event: TransitionEvent,
    actor: TransitionActor,
    extra: { reason?: string; meta?: Record<string, unknown>; data?: Prisma.BookingUpdateInput; expectedVersion?: number } = {},
  ): Promise<Booking> {
    this.assertCan(b, event, actor);
    if (extra.expectedVersion !== undefined && extra.expectedVersion !== b.version) {
      throw new DomainError('VERSION_CONFLICT', '예약이 다른 곳에서 변경되었어요. 새로 고친 뒤 다시 시도해 주세요', { currentVersion: b.version });
    }
    const to = nextStatus(b.status, event);
    const updated = await tx.booking.update({
      where: { id: b.id },
      data: { status: to, version: { increment: 1 }, ...(extra.data ?? {}) },
    });
    await tx.bookingEvent.create({
      data: { bookingId: b.id, fromStatus: b.status, toStatus: to, actorType: actor.type, actorId: actor.id ?? null, reason: extra.reason, meta: (extra.meta ?? undefined) as Prisma.InputJsonValue | undefined },
    });
    return updated;
  }

  async recordCreate(tx: Tx, b: Booking, actor: TransitionActor, meta?: Record<string, unknown>) {
    await tx.bookingEvent.create({ data: { bookingId: b.id, fromStatus: null, toStatus: b.status, actorType: actor.type, actorId: actor.id ?? null, meta: meta as Prisma.InputJsonValue | undefined } });
  }
}

/** $queryRaw snake_case → Prisma camelCase Booking */
export function mapRow(r: any): LockedBooking {
  return {
    id: r.id, bookingNo: r.booking_no, businessId: r.business_id, kind: r.kind, scheduleId: r.schedule_id, userId: r.user_id, guestName: r.guest_name, guestPhone: r.guest_phone,
    partySize: r.party_size, status: r.status, source: r.source, holdExpiresAt: r.hold_expires_at, approvalExpiresAt: r.approval_expires_at, version: r.version,
    confirmModeSnapshot: r.confirm_mode_snapshot, pricePerPerson: r.price_per_person, amountTotal: r.amount_total, amountDeposit: r.amount_deposit, amountPaid: r.amount_paid,
    amountRefunded: r.amount_refunded, amountOnsite: r.amount_onsite, amountPaidOnsite: r.amount_paid_onsite, paymentMethod: r.payment_method, policyId: r.policy_id, policyVersion: r.policy_version,
    policySnapshot: r.policy_snapshot, requestNote: r.request_note, cancelReason: r.cancel_reason, cancelNote: r.cancel_note, cancelledAt: r.cancelled_at, confirmedAt: r.confirmed_at,
    createdByUserId: r.created_by_user_id, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
