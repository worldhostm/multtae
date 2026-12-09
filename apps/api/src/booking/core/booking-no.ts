import type { Tx } from '../../prisma/prisma.service';

/** MT-YYMMDD-NNNN (전역 시퀀스, 유니크는 DB 제약) */
export async function nextBookingNo(tx: Tx, now: Date): Promise<string> {
  const rows = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_no_seq') AS n`;
  const n = Number(rows[0]!.n);
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  const yymmdd = kst.toISOString().slice(2, 10).replace(/-/g, '');
  return `MT-${yymmdd}-${String(n % 10_000).padStart(4, '0')}${n >= 10_000 ? `-${Math.floor(n / 10_000)}` : ''}`;
}
