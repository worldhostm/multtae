import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { OutboxService } from '../outbox/outbox.service';
import type { Tx } from '../prisma/prisma.service';

/** 도메인 트랜잭션 안에서 실시간 이벤트를 outbox로 예약한다 (8.1). */
@Injectable()
export class RealtimeService {
  constructor(private readonly outbox: OutboxService) {}

  async emit(tx: Tx, room: string, event: string, data: Record<string, unknown>, aggregateVersion?: number) {
    const eventId = randomUUID();
    await this.outbox.enqueue(tx, {
      type: 'REALTIME_EMIT',
      aggregateId: room,
      dedupeKey: `rt:${eventId}`,
      payload: { room, event, data: { ...data, aggregateVersion }, eventId },
    });
  }

  async availabilityChanged(tx: Tx, scheduleId: string, remaining: number, version: number) {
    await this.emit(tx, `schedule:${scheduleId}`, 'availability.changed', { scheduleId, remaining }, version);
  }
  async bookingChanged(tx: Tx, b: { id: string; businessId: string; status: string; version: number }, created = false) {
    await this.emit(tx, `business:${b.businessId}`, created ? 'booking.created' : 'booking.updated', { bookingId: b.id, status: b.status }, b.version);
    await this.emit(tx, `booking:${b.id}`, 'status.changed', { bookingId: b.id, status: b.status }, b.version);
  }
}
