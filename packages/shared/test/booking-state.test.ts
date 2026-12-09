import { describe, expect, it } from 'vitest';
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_STATUSES,
  BOOKING_TRANSITIONS,
  canTransition,
  isTerminal,
  nextStatus,
} from '../src';

describe('booking state machine', () => {
  it('follows 6.1 happy path', () => {
    expect(nextStatus('NEW', 'HOLD')).toBe('HELD');
    expect(nextStatus('HELD', 'SUBMIT_DETAILS')).toBe('PENDING_PAYMENT');
    expect(nextStatus('PENDING_PAYMENT', 'START_PAYMENT')).toBe('PAYMENT_PROCESSING');
    expect(nextStatus('PAYMENT_PROCESSING', 'PAYMENT_SUCCESS_INSTANT')).toBe('CONFIRMED');
    expect(nextStatus('PAYMENT_PROCESSING', 'PAYMENT_SUCCESS_APPROVAL')).toBe('PENDING_APPROVAL');
    expect(nextStatus('PENDING_APPROVAL', 'APPROVE')).toBe('CONFIRMED');
    expect(nextStatus('CONFIRMED', 'DEPART')).toBe('DEPARTURE_CONFIRMED');
    expect(nextStatus('DEPARTURE_CONFIRMED', 'COMPLETE')).toBe('COMPLETED');
  });

  it('phone booking goes straight to CONFIRMED', () => {
    expect(nextStatus('NEW', 'OWNER_CREATE')).toBe('CONFIRMED');
    expect(canTransition('NEW', 'OWNER_CREATE', 'CUSTOMER')).toBe(false);
    expect(canTransition('NEW', 'OWNER_CREATE', 'STAFF')).toBe(true);
  });

  it('PAYMENT_PROCESSING cannot be cancelled by customer or expired by system', () => {
    expect(canTransition('PAYMENT_PROCESSING', 'CUSTOMER_CANCEL')).toBe(false);
    expect(canTransition('PAYMENT_PROCESSING', 'EXPIRE')).toBe(false);
    // 일정 전체 취소는 허용
    expect(canTransition('PAYMENT_PROCESSING', 'BUSINESS_CANCEL', 'SYSTEM')).toBe(true);
  });

  it('terminal states have no outgoing transitions', () => {
    for (const s of BOOKING_STATUSES.filter(isTerminal)) {
      expect(BOOKING_TRANSITIONS.filter((t) => t.from === s)).toHaveLength(0);
    }
  });

  it('every releasing transition targets a terminal status', () => {
    for (const t of BOOKING_TRANSITIONS.filter((t) => t.releasesInventory)) {
      expect(isTerminal(t.to)).toBe(true);
    }
  });

  it('active statuses are exactly the inventory-occupying ones', () => {
    expect([...ACTIVE_BOOKING_STATUSES].sort()).toEqual(
      ['HELD', 'PENDING_PAYMENT', 'PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].sort(),
    );
  });

  it('throws on invalid transition', () => {
    expect(() => nextStatus('COMPLETED', 'CUSTOMER_CANCEL')).toThrowError(/Invalid transition/);
  });
});
