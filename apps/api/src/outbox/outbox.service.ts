import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OutboxType } from '@multtae/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../prisma/prisma.service';

export interface OutboxEnqueue {
  type: OutboxType;
  aggregateId: string;
  /** 같은 업무 효과의 중복 등록을 막는 키 */
  dedupeKey: string;
  payload: Record<string, unknown>;
  availableAt?: Date;
}

export type OutboxHandler = (payload: any, job: { eventId: string; attempts: number }) => Promise<void>;

const MAX_ATTEMPTS = 3;
const LEASE_SEC = 60;

/**
 * 5.4·8.2: 도메인 변경과 같은 트랜잭션에서 생성, FOR UPDATE SKIP LOCKED 선점, lease 기반 완료.
 */
@Injectable()
export class OutboxService {
  private readonly log = new Logger(OutboxService.name);
  private readonly handlers = new Map<string, OutboxHandler>();

  constructor(private readonly prisma: PrismaService) {}

  register(type: OutboxType, handler: OutboxHandler) {
    this.handlers.set(type, handler);
  }

  /** 반드시 도메인 트랜잭션(tx) 안에서 호출한다. 중복 dedupeKey는 무시. */
  async enqueue(tx: Tx, items: OutboxEnqueue | OutboxEnqueue[]): Promise<void> {
    const list = Array.isArray(items) ? items : [items];
    if (list.length === 0) return;
    await tx.outbox.createMany({
      data: list.map((i) => ({
        eventId: randomUUID(),
        type: i.type,
        aggregateId: i.aggregateId,
        dedupeKey: i.dedupeKey,
        payload: i.payload as Prisma.InputJsonValue,
        availableAt: i.availableAt ?? new Date(),
      })),
      skipDuplicates: true,
    });
  }

  /** 배치 선점 → 커밋 → 외부 호출 → lease_token 일치 시 완료. 반환: 처리 건수 */
  async processBatch(limit = 20): Promise<number> {
    const leaseToken = randomUUID();
    const claimed = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ event_id: string; type: string; payload: any; attempts: number }[]>`
        WITH picked AS (
          SELECT event_id FROM outbox
          WHERE (status = 'PENDING' AND available_at <= clock_timestamp())
             OR (status = 'PROCESSING' AND locked_until < clock_timestamp())
          ORDER BY available_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE outbox o SET status = 'PROCESSING', lease_token = ${leaseToken}::uuid,
               locked_until = clock_timestamp() + make_interval(secs => ${LEASE_SEC}), attempts = o.attempts + 1, updated_at = now()
        FROM picked WHERE o.event_id = picked.event_id
        RETURNING o.event_id, o.type, o.payload, o.attempts`;
      return rows;
    });

    for (const job of claimed) {
      const handler = this.handlers.get(job.type);
      try {
        if (!handler) throw new Error(`no handler for ${job.type}`);
        await handler(job.payload, { eventId: job.event_id, attempts: job.attempts });
        await this.prisma.$executeRaw`UPDATE outbox SET status = 'DONE', lease_token = NULL, locked_until = NULL, updated_at = now()
          WHERE event_id = ${job.event_id}::uuid AND lease_token = ${leaseToken}::uuid`;
      } catch (e) {
        const msg = (e as Error).message?.slice(0, 500) ?? String(e);
        const dead = job.attempts >= MAX_ATTEMPTS && !isPaymentJob(job.type);
        const backoffSec = Math.min(600, 2 ** job.attempts * 5) + Math.floor(Math.random() * 5);
        if (dead) this.log.error(`outbox DEAD ${job.type} ${job.event_id}: ${msg}`);
        else this.log.warn(`outbox retry ${job.type} ${job.event_id} (attempt ${job.attempts}): ${msg}`);
        await this.prisma.$executeRaw`UPDATE outbox SET status = ${dead ? 'DEAD' : 'PENDING'}::"OutboxStatus", last_error = ${msg},
          lease_token = NULL, locked_until = NULL, available_at = clock_timestamp() + make_interval(secs => ${backoffSec}), updated_at = now()
          WHERE event_id = ${job.event_id}::uuid AND lease_token = ${leaseToken}::uuid`;
      }
    }
    return claimed.length;
  }

  async listFailed(limit = 50) {
    return this.prisma.outbox.findMany({ where: { status: 'DEAD' }, orderBy: { updatedAt: 'desc' }, take: limit });
  }

  /** 운영 재처리: DEAD → PENDING (감사 로그는 CLI가 남긴다) */
  async retry(eventId: string) {
    return this.prisma.outbox.update({ where: { eventId }, data: { status: 'PENDING', attempts: 0, availableAt: new Date(), lastError: null } });
  }

  async oldestPendingAgeSec(): Promise<number> {
    const r = await this.prisma.$queryRaw<{ age: number | null }[]>`SELECT EXTRACT(EPOCH FROM clock_timestamp() - min(available_at))::float AS age FROM outbox WHERE status IN ('PENDING','PROCESSING')`;
    return r[0]?.age ?? 0;
  }
}

/** 결제·환불 작업은 횟수로 DEAD 처리하지 않고 조회로 수렴한다 (8.2) */
function isPaymentJob(type: string) {
  return type === 'REFUND_EXECUTE' || type === 'PAYMENT_RECONCILE';
}
