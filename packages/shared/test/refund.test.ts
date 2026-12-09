import { describe, expect, it } from 'vitest';
import { calcRefund, InvalidPolicyError, kstCalendarDaysBetween, validateRules } from '../src';

const rules = [
  { days_before: 7, refund_pct: 100 },
  { days_before: 3, refund_pct: 70 },
  { days_before: 1, refund_pct: 30 },
  { days_before: 0, refund_pct: 0 },
];
// 출항: 2026-12-20 05:00 KST
const departAt = new Date('2026-12-20T05:00:00+09:00');

describe('calcRefund (6.4)', () => {
  it('applies 70% when 3~6 days before, floors to won', () => {
    const r = calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-16T23:59:00+09:00'), amountPaid: 45_001, basis: 'CUSTOMER' });
    expect(r.daysBefore).toBe(4);
    expect(r.refundPct).toBe(70);
    expect(r.refundAmount).toBe(31_500); // floor(45001*0.7)=31500.7→31500
  });

  it('uses KST calendar date, not 24h windows (midnight boundary)', () => {
    // 12-19 00:10 KST == 12-18 15:10 UTC. 달력상 1일 전 → 30%
    const r = calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-18T15:10:00Z'), amountPaid: 100_000, basis: 'CUSTOMER' });
    expect(r.daysBefore).toBe(1);
    expect(r.refundPct).toBe(30);
    // 12-18 23:50 KST → 2일 전 → 1일 규칙(30%) (3일 미만)
    const r2 = calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-18T23:50:00+09:00'), amountPaid: 100_000, basis: 'CUSTOMER' });
    expect(r2.daysBefore).toBe(2);
    expect(r2.refundPct).toBe(30);
  });

  it('same day = 0%, after departure = 0%', () => {
    expect(calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-20T04:00:00+09:00'), amountPaid: 50_000, basis: 'CUSTOMER' }).refundAmount).toBe(0);
    expect(calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-21T04:00:00+09:00'), amountPaid: 50_000, basis: 'CUSTOMER' }).refundAmount).toBe(0);
  });

  it('subtracts already refunded amount and never exceeds balance', () => {
    const r = calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-10T10:00:00+09:00'), amountPaid: 50_000, amountRefunded: 20_000, basis: 'CUSTOMER' });
    expect(r.refundPct).toBe(100);
    expect(r.refundAmount).toBe(30_000);
    const r2 = calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-16T10:00:00+09:00'), amountPaid: 50_000, amountRefunded: 40_000, basis: 'CUSTOMER' });
    expect(r2.refundAmount).toBe(0); // floor(35000)-40000 <0 → 0
  });

  it('business reason refunds full paid balance without truncation and ignores rules', () => {
    const r = calcRefund({ rules: [], departAt, cancelledAt: new Date('2026-12-20T04:59:00+09:00'), amountPaid: 33_333, amountRefunded: 1, basis: 'BUSINESS' });
    expect(r.refundPct).toBe(100);
    expect(r.refundAmount).toBe(33_332);
  });

  it('1-won edge', () => {
    const r = calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-16T10:00:00+09:00'), amountPaid: 1, basis: 'CUSTOMER' });
    expect(r.refundAmount).toBe(0);
  });

  it('unpaid booking (amountPaid=0) refunds 0', () => {
    expect(calcRefund({ rules, departAt, cancelledAt: new Date('2026-12-10T10:00:00+09:00'), amountPaid: 0, basis: 'CUSTOMER' }).refundAmount).toBe(0);
  });

  it('rejects invalid policy', () => {
    expect(validateRules([])).toBe(false);
    expect(validateRules([{ days_before: 3, refund_pct: 50 }])).toBe(false); // no day-0 rule
    expect(validateRules([{ days_before: 0, refund_pct: 101 }])).toBe(false);
    expect(() => calcRefund({ rules: [], departAt, cancelledAt: new Date(), amountPaid: 1000, basis: 'CUSTOMER' })).toThrow(InvalidPolicyError);
  });
});

describe('kstCalendarDaysBetween', () => {
  it('counts KST calendar days', () => {
    expect(kstCalendarDaysBetween(new Date('2026-12-18T15:00:00Z'), new Date('2026-12-19T15:00:00Z'))).toBe(1);
    expect(kstCalendarDaysBetween(new Date('2026-12-18T14:59:00Z'), new Date('2026-12-18T15:00:00Z'))).toBe(1); // 23:59 → 00:00 KST
  });
});
