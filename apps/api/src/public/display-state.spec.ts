import { describe, expect, it } from 'vitest';
import { displayState } from './public.controller';

describe('displayState (14.3 잔여석 상태)', () => {
  it('maps status and remaining', () => {
    expect(displayState('OPEN', 8, 10, false)).toBe('available');
    expect(displayState('OPEN', 2, 10, false)).toBe('few-left');
    expect(displayState('OPEN', 0, 10, false)).toBe('closed');
    expect(displayState('OPEN', 5, 10, true)).toBe('closed');
    expect(displayState('SUSPENDED', 5, 10, false)).toBe('suspended');
    expect(displayState('CANCELLED_WEATHER', 5, 10, false)).toBe('weather-cancel');
    expect(displayState('DEPARTURE_CONFIRMED', 5, 10, false)).toBe('departure-ok');
  });
});
