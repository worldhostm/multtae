import { Injectable } from '@nestjs/common';
import type { ScheduleStatus } from '@prisma/client';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { DomainError, notFound } from '../common/errors/domain.error';

export interface LockedSchedule {
  id: string;
  business_id: string;
  product_id: string;
  date: Date;
  depart_at: Date;
  return_at: Date;
  booking_closes_at: Date;
  capacity: number;
  price_per_person: number;
  status: ScheduleStatus;
  version: number;
}

export interface InventorySnapshot {
  schedule: LockedSchedule;
  /** 잠금 획득 직후의 DB 시각 (6.2) */
  now: Date;
  reserved: number;
  remaining: number;
}

/**
 * 6.2: 같은 일정의 모든 재고 변경은 fishing_schedules 행 FOR UPDATE 부터 시작한다.
 * 잔여석 = capacity - Σ party_size(확정 점유 상태 ∪ 미만료 홀드)
 */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async lockSchedule(tx: Tx, scheduleId: string): Promise<LockedSchedule> {
    const rows = await tx.$queryRaw<LockedSchedule[]>`
      SELECT id, business_id, product_id, date, depart_at, return_at, booking_closes_at, capacity, price_per_person, status, version
      FROM fishing_schedules WHERE id = ${scheduleId}::uuid FOR UPDATE`;
    const s = rows[0];
    if (!s) throw notFound('일정');
    return s;
  }

  /** 잠금을 이미 얻은 뒤 호출. excludeBookingId: 인원 변경 시 현재 예약 제외 */
  async countReserved(tx: Tx, scheduleId: string, now: Date, excludeBookingId?: string): Promise<number> {
    const rows = await tx.$queryRaw<{ reserved: number | bigint | null }[]>`
      SELECT COALESCE(SUM(party_size), 0) AS reserved FROM bookings
      WHERE schedule_id = ${scheduleId}::uuid
        AND (${excludeBookingId ?? null}::uuid IS NULL OR id <> ${excludeBookingId ?? null}::uuid)
        AND (
          status IN ('PAYMENT_PROCESSING','PENDING_APPROVAL','CONFIRMED','DEPARTURE_CONFIRMED')
          OR (status IN ('HELD','PENDING_PAYMENT') AND hold_expires_at > ${now})
        )`;
    return Number(rows[0]?.reserved ?? 0);
  }

  async lockAndSnapshot(tx: Tx, scheduleId: string, excludeBookingId?: string): Promise<InventorySnapshot> {
    const schedule = await this.lockSchedule(tx, scheduleId);
    const now = await this.prisma.dbNow(tx);
    const reserved = await this.countReserved(tx, scheduleId, now, excludeBookingId);
    return { schedule, now, reserved, remaining: Math.max(0, schedule.capacity - reserved) };
  }

  /** 판매 가능(OPEN·마감 전) 검증 */
  assertSellable(snap: InventorySnapshot) {
    const s = snap.schedule;
    if (s.status !== 'OPEN') throw new DomainError('SCHEDULE_NOT_OPEN', scheduleStatusMessage(s.status), { status: s.status });
    if (s.booking_closes_at <= snap.now) throw new DomainError('SCHEDULE_NOT_OPEN', '예약이 마감된 일정이에요', { status: 'CLOSED_BY_TIME' });
  }

  assertCapacity(snap: InventorySnapshot, partySize: number, requestId?: string) {
    if (snap.remaining < partySize) {
      throw new DomainError('SEAT_CONFLICT', snap.remaining > 0 ? `방금 다른 분이 먼저 예약했어요. 지금은 ${snap.remaining}자리 남았어요` : '방금 마감되었어요', { remaining: snap.remaining, requestId });
    }
  }

  async bumpScheduleVersion(tx: Tx, scheduleId: string): Promise<number> {
    const r = await tx.fishingSchedule.update({ where: { id: scheduleId }, data: { version: { increment: 1 } }, select: { version: true } });
    return r.version;
  }

  /** 표시용(참고값) 잔여석 일괄 조회. 잠금 없음, no-store 응답에 사용 */
  async remainingForSchedules(scheduleIds: string[]): Promise<Map<string, number>> {
    if (scheduleIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<{ schedule_id: string; reserved: number | bigint }[]>`
      SELECT schedule_id, COALESCE(SUM(party_size),0) AS reserved FROM bookings
      WHERE schedule_id = ANY(${scheduleIds}::uuid[])
        AND (status IN ('PAYMENT_PROCESSING','PENDING_APPROVAL','CONFIRMED','DEPARTURE_CONFIRMED')
          OR (status IN ('HELD','PENDING_PAYMENT') AND hold_expires_at > clock_timestamp()))
      GROUP BY schedule_id`;
    return new Map(rows.map((r) => [r.schedule_id, Number(r.reserved)]));
  }
}

export function scheduleStatusMessage(status: ScheduleStatus): string {
  switch (status) {
    case 'CLOSED': return '예약이 마감된 일정이에요';
    case 'SUSPENDED': return '휴항 일정이에요';
    case 'DEPARTURE_CONFIRMED': return '출항이 확정되어 추가 예약을 받지 않아요';
    case 'CANCELLED_WEATHER': return '기상 악화로 취소된 일정이에요';
    case 'CANCELLED_BUSINESS': return '업체 사정으로 취소된 일정이에요';
    case 'DONE': return '종료된 일정이에요';
    default: return '예약할 수 없는 일정이에요';
  }
}
