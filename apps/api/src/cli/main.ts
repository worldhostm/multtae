/**
 * 16.1 운영 CLI. 서비스의 권한·멱등·감사 로직을 그대로 호출한다. raw SQL 상태 수정은 사용하지 않는다.
 *
 *   pnpm cli business list [--status UNDER_REVIEW]
 *   pnpm cli business approve <businessId> [--reason ...]
 *   pnpm cli business reject <businessId> --reason ...
 *   pnpm cli payments reconcile [--dry-run]
 *   pnpm cli jobs list-failed
 *   pnpm cli jobs retry --event-id <eventId>
 *   pnpm cli jobs run <expireHolds|outbox|scheduled|complete>
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { BusinessService } from '../catalog/business.service';
import { PaymentService } from '../payment/payment.service';
import { OutboxService } from '../outbox/outbox.service';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';

function parse(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v && !v.startsWith('--')) { flags[k] = v; i++; } else flags[k] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}

async function main() {
  process.env.JOBS_ENABLED = 'false';
  const { positional, flags } = parse(process.argv.slice(2));
  const [group, cmd, arg] = positional;
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const audit = (action: string, targetType: string, targetId: string | null, meta?: unknown) =>
    prisma.auditLog.create({ data: { actorType: 'OPERATOR_CLI', actorId: null, targetType, targetId, action, reason: typeof flags.reason === 'string' ? flags.reason : null, meta: { argv: process.argv.slice(2), operator: process.env.USER, ...(meta as object) } } });
  try {
    if (group === 'business') {
      const biz = app.get(BusinessService);
      if (cmd === 'list') console.table(await biz.listForReview((flags.status as any) ?? 'UNDER_REVIEW'));
      else if (cmd === 'approve' || cmd === 'reject') {
        if (!arg) throw new Error('businessId required');
        const r = await biz.review(arg, cmd === 'approve' ? 'APPROVE' : 'REJECT', null, flags.reason as string | undefined);
        await audit(`CLI_BUSINESS_${cmd.toUpperCase()}`, 'business', arg, r);
        console.log(r);
      } else throw new Error('usage: business list|approve|reject');
    } else if (group === 'payments' && cmd === 'reconcile') {
      const payments = app.get(PaymentService);
      const unresolved = await prisma.paymentAttempt.findMany({ where: { status: { in: ['PROCESSING', 'UNKNOWN'] } }, include: { payment: true } });
      const refunds = await prisma.refund.findMany({ where: { status: { in: ['UNKNOWN', 'PROCESSING', 'FAILED'] } }, include: { payment: true } });
      console.log(`unresolved attempts: ${unresolved.length}`); console.table(unresolved.map((a) => ({ attempt: a.id, order: a.payment.orderId, amount: a.payment.amount, status: a.status, since: a.requestedAt })));
      console.log(`refunds needing attention: ${refunds.length}`); console.table(refunds.map((r) => ({ refund: r.id, order: r.payment.orderId, amount: r.amount, status: r.status, error: r.lastError })));
      if (!flags['dry-run']) {
        const r = await payments.sweepUnresolved();
        await audit('CLI_PAYMENTS_RECONCILE', 'payments', null, r);
        console.log('sweep result', r);
      }
    } else if (group === 'jobs') {
      const outbox = app.get(OutboxService);
      const jobs = app.get(JobsService);
      if (cmd === 'list-failed') console.table((await outbox.listFailed()).map((o) => ({ eventId: o.eventId, type: o.type, attempts: o.attempts, error: o.lastError?.slice(0, 80), updated: o.updatedAt })));
      else if (cmd === 'retry') {
        const id = flags['event-id'];
        if (typeof id !== 'string') throw new Error('--event-id required');
        const r = await outbox.retry(id);
        await audit('CLI_OUTBOX_RETRY', 'outbox', id, { type: r.type });
        console.log('requeued', r.eventId, r.type);
      } else if (cmd === 'run') {
        const map: Record<string, () => Promise<unknown>> = { expireHolds: () => jobs.expireHoldsNow(), outbox: () => outbox.processBatch(100), scheduled: () => jobs.processScheduledNow(), complete: () => jobs.completeSchedulesNow() };
        const fn = map[arg ?? ''];
        if (!fn) throw new Error(`usage: jobs run ${Object.keys(map).join('|')}`);
        console.log(await fn());
      } else throw new Error('usage: jobs list-failed|retry|run');
    } else {
      console.log('usage: business|payments|jobs ... (see src/cli/main.ts)');
    }
  } finally {
    await app.close();
  }
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
