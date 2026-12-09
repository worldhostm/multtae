import { describe, expect, it } from 'vitest';
import { calcPricing, phoneSchema, quickBookingSchema, renderNotification } from '../src';

describe('calcPricing', () => {
  it('deposit rate floors', () => {
    expect(calcPricing({ pricePerPerson: 45_000, partySize: 3, depositMode: 'DEPOSIT_RATE', depositRate: 33 })).toEqual({
      amountTotal: 135_000, amountDeposit: 44_550, amountOnsite: 90_450,
    });
  });
  it('full and onsite', () => {
    expect(calcPricing({ pricePerPerson: 10_000, partySize: 2, depositMode: 'FULL', depositRate: 0 }).amountDeposit).toBe(20_000);
    expect(calcPricing({ pricePerPerson: 10_000, partySize: 2, depositMode: 'FULL', depositRate: 0, onsite: true }).amountDeposit).toBe(0);
  });
});

describe('phoneSchema', () => {
  it('normalizes to E.164', () => {
    expect(phoneSchema.parse('010-1234-5678')).toBe('+821012345678');
    expect(phoneSchema.parse('+821012345678')).toBe('+821012345678');
    expect(() => phoneSchema.parse('12345')).toThrow();
  });
  it('quick booking schema', () => {
    const r = quickBookingSchema.safeParse({ scheduleId: '00000000-0000-4000-8000-000000000000', guestName: '김철수', guestPhone: '01012345678', partySize: 2, paymentMethod: 'ONSITE' });
    expect(r.success).toBe(true);
  });
});

describe('notification templates', () => {
  it('renders with vars', () => {
    const n = renderNotification('BOOKING_CANCELLED_CUSTOMER', { bookingNo: 'MT-261209-0001', refundAmount: 31500, refundPct: 70 });
    expect(n.body).toContain('31,500원');
    expect(n.kind).toBe('TRANSACTIONAL');
  });
});
