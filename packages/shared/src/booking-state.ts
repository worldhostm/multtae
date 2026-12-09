import type { ActorType, BookingStatus } from './enums';

export type TransitionEvent =
  | 'HOLD'
  | 'SUBMIT_DETAILS'
  | 'EXPIRE'
  | 'START_PAYMENT'
  | 'PAYMENT_SUCCESS_INSTANT'
  | 'PAYMENT_SUCCESS_APPROVAL'
  | 'PAYMENT_NOT_APPROVED'
  | 'PAYMENT_NOT_APPROVED_EXPIRED'
  | 'OWNER_CREATE'
  | 'APPROVE'
  | 'REJECT'
  | 'APPROVAL_TIMEOUT'
  | 'DEPART'
  | 'COMPLETE'
  | 'NO_SHOW'
  | 'CUSTOMER_CANCEL'
  | 'BUSINESS_CANCEL';

export interface TransitionRule {
  from: BookingStatus | 'NEW';
  to: BookingStatus;
  event: TransitionEvent;
  actors: readonly ActorType[];
  /** true면 전이 후 재고 점유가 해제된다 */
  releasesInventory: boolean;
}

const ALL: readonly ActorType[] = ['CUSTOMER', 'OWNER', 'STAFF', 'SYSTEM'];
const BUSINESS: readonly ActorType[] = ['OWNER', 'STAFF'];
const SYSTEM: readonly ActorType[] = ['SYSTEM'];
const CUSTOMER: readonly ActorType[] = ['CUSTOMER'];

/** 기획서 6.1 전이표. 서버는 여기에 권한·조건 검증을 추가한다. */
export const BOOKING_TRANSITIONS: readonly TransitionRule[] = [
  { from: 'NEW', to: 'HELD', event: 'HOLD', actors: CUSTOMER, releasesInventory: false },
  { from: 'HELD', to: 'PENDING_PAYMENT', event: 'SUBMIT_DETAILS', actors: CUSTOMER, releasesInventory: false },
  { from: 'HELD', to: 'EXPIRED', event: 'EXPIRE', actors: SYSTEM, releasesInventory: true },
  { from: 'PENDING_PAYMENT', to: 'EXPIRED', event: 'EXPIRE', actors: SYSTEM, releasesInventory: true },
  { from: 'PENDING_PAYMENT', to: 'PAYMENT_PROCESSING', event: 'START_PAYMENT', actors: CUSTOMER, releasesInventory: false },
  { from: 'PAYMENT_PROCESSING', to: 'CONFIRMED', event: 'PAYMENT_SUCCESS_INSTANT', actors: SYSTEM, releasesInventory: false },
  { from: 'PAYMENT_PROCESSING', to: 'PENDING_APPROVAL', event: 'PAYMENT_SUCCESS_APPROVAL', actors: SYSTEM, releasesInventory: false },
  { from: 'PAYMENT_PROCESSING', to: 'PENDING_PAYMENT', event: 'PAYMENT_NOT_APPROVED', actors: SYSTEM, releasesInventory: false },
  { from: 'PAYMENT_PROCESSING', to: 'EXPIRED', event: 'PAYMENT_NOT_APPROVED_EXPIRED', actors: SYSTEM, releasesInventory: true },
  { from: 'NEW', to: 'CONFIRMED', event: 'OWNER_CREATE', actors: BUSINESS, releasesInventory: false },
  { from: 'PENDING_APPROVAL', to: 'CONFIRMED', event: 'APPROVE', actors: BUSINESS, releasesInventory: false },
  { from: 'PENDING_APPROVAL', to: 'CANCELLED_BUSINESS', event: 'REJECT', actors: BUSINESS, releasesInventory: true },
  { from: 'PENDING_APPROVAL', to: 'CANCELLED_BUSINESS', event: 'APPROVAL_TIMEOUT', actors: SYSTEM, releasesInventory: true },
  { from: 'CONFIRMED', to: 'DEPARTURE_CONFIRMED', event: 'DEPART', actors: BUSINESS, releasesInventory: false },
  { from: 'CONFIRMED', to: 'COMPLETED', event: 'COMPLETE', actors: [...BUSINESS, 'SYSTEM'], releasesInventory: false },
  { from: 'DEPARTURE_CONFIRMED', to: 'COMPLETED', event: 'COMPLETE', actors: [...BUSINESS, 'SYSTEM'], releasesInventory: false },
  { from: 'CONFIRMED', to: 'NO_SHOW', event: 'NO_SHOW', actors: BUSINESS, releasesInventory: false },
  { from: 'DEPARTURE_CONFIRMED', to: 'NO_SHOW', event: 'NO_SHOW', actors: BUSINESS, releasesInventory: false },
  ...(['HELD', 'PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'] as const).map(
    (from): TransitionRule => ({ from, to: 'CANCELLED_CUSTOMER', event: 'CUSTOMER_CANCEL', actors: CUSTOMER, releasesInventory: true }),
  ),
  ...(['HELD', 'PENDING_PAYMENT', 'PAYMENT_PROCESSING', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'] as const).map(
    (from): TransitionRule => ({ from, to: 'CANCELLED_BUSINESS', event: 'BUSINESS_CANCEL', actors: [...BUSINESS, 'SYSTEM'], releasesInventory: true }),
  ),
];

export function findTransition(
  from: BookingStatus | 'NEW',
  event: TransitionEvent,
): TransitionRule | undefined {
  return BOOKING_TRANSITIONS.find((t) => t.from === from && t.event === event);
}

export function canTransition(
  from: BookingStatus | 'NEW',
  event: TransitionEvent,
  actor?: ActorType,
): boolean {
  const rule = findTransition(from, event);
  if (!rule) return false;
  return actor ? rule.actors.includes(actor) : true;
}

export function nextStatus(from: BookingStatus | 'NEW', event: TransitionEvent): BookingStatus {
  const rule = findTransition(from, event);
  if (!rule) throw new InvalidTransitionError(from, event);
  return rule.to;
}

export class InvalidTransitionError extends Error {
  readonly code = 'INVALID_TRANSITION' as const;
  constructor(
    readonly from: BookingStatus | 'NEW',
    readonly event: TransitionEvent,
  ) {
    super(`Invalid transition: ${from} --${event}-->`);
  }
}

export function isTerminal(status: BookingStatus): boolean {
  return (
    status === 'COMPLETED' ||
    status === 'NO_SHOW' ||
    status === 'EXPIRED' ||
    status === 'CANCELLED_CUSTOMER' ||
    status === 'CANCELLED_BUSINESS'
  );
}

export { ALL as ALL_ACTORS };
