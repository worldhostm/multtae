/** 기획서 6.1 예약 상태. 종료 상태는 삭제하지 않고 보존한다. */
export const BOOKING_STATUSES = [
  'HELD',
  'PENDING_PAYMENT',
  'PAYMENT_PROCESSING',
  'PENDING_APPROVAL',
  'CONFIRMED',
  'DEPARTURE_CONFIRMED',
  'COMPLETED',
  'NO_SHOW',
  'EXPIRED',
  'CANCELLED_CUSTOMER',
  'CANCELLED_BUSINESS',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** 만료 시각과 무관하게 재고를 점유하는 상태 (6.2) */
export const FIRM_OCCUPYING_STATUSES = [
  'PAYMENT_PROCESSING',
  'PENDING_APPROVAL',
  'CONFIRMED',
  'DEPARTURE_CONFIRMED',
] as const satisfies readonly BookingStatus[];

/** hold_expires_at > now 인 동안만 재고를 점유하는 상태 (6.2) */
export const HOLD_STATUSES = ['HELD', 'PENDING_PAYMENT'] as const satisfies readonly BookingStatus[];

/** 일정 취소 시 함께 취소되는 "활성 예약" (6.5) */
export const ACTIVE_BOOKING_STATUSES = [
  ...HOLD_STATUSES,
  ...FIRM_OCCUPYING_STATUSES,
] as const satisfies readonly BookingStatus[];

export const TERMINAL_BOOKING_STATUSES = [
  'COMPLETED',
  'NO_SHOW',
  'EXPIRED',
  'CANCELLED_CUSTOMER',
  'CANCELLED_BUSINESS',
] as const satisfies readonly BookingStatus[];

export const SCHEDULE_STATUSES = [
  'OPEN',
  'CLOSED',
  'SUSPENDED',
  'DEPARTURE_CONFIRMED',
  'CANCELLED_WEATHER',
  'CANCELLED_BUSINESS',
  'DONE',
] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const SCHEDULE_DECISIONS = ['DEPART', 'CANCEL_WEATHER', 'CANCEL_BUSINESS'] as const;
export type ScheduleDecision = (typeof SCHEDULE_DECISIONS)[number];

export const BULK_SCHEDULE_ACTIONS = ['CLOSE', 'OPEN', 'SET_CAPACITY', 'SET_PRICE', 'SUSPEND'] as const;
export type BulkScheduleAction = (typeof BULK_SCHEDULE_ACTIONS)[number];

export const BOOKING_SOURCES = ['APP', 'WEB', 'PHONE'] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

export const PAYMENT_METHODS = ['PG', 'ONSITE', 'TRANSFER', 'LINK'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const CANCEL_REASONS = ['CUSTOMER', 'WEATHER', 'BUSINESS', 'REJECTED', 'TIMEOUT'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export const ACTOR_TYPES = ['CUSTOMER', 'OWNER', 'STAFF', 'SYSTEM'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const PAYMENT_STATUSES = [
  'READY',
  'PROCESSING',
  'UNKNOWN',
  'DONE',
  'CANCELED',
  'PARTIAL_CANCELED',
  'FAILED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_STATUSES = ['REQUESTED', 'PROCESSING', 'UNKNOWN', 'DONE', 'FAILED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const BUSINESS_STATUSES = ['DRAFT', 'UNDER_REVIEW', 'ACTIVE', 'SUSPENDED'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const BUSINESS_TYPES = ['FISHING_BOAT', 'FISHING_SPOT', 'LODGING'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_ROLES = ['OWNER', 'MANAGER', 'STAFF'] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export const PLATFORM_ROLES = ['USER', 'ADMIN'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const CONFIRM_MODES = ['INSTANT', 'APPROVAL'] as const;
export type ConfirmMode = (typeof CONFIRM_MODES)[number];

export const DEPOSIT_MODES = ['DEPOSIT_RATE', 'FULL', 'ONSITE_ALLOWED'] as const;
export type DepositMode = (typeof DEPOSIT_MODES)[number];

export const OTP_PURPOSES = ['SIGNUP', 'GUEST_BOOKING', 'LOOKUP', 'CLAIM_BUSINESS'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const NOTIFICATION_CHANNELS = ['INAPP', 'WEBPUSH', 'ALIMTALK', 'SMS', 'EMAIL'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_CATEGORIES = ['BOOKING', 'DEPARTURE', 'PROMO'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/** 기획서 알림 정책 8종 (9장) */
export const NOTIFICATION_TYPES = [
  'BOOKING_CONFIRMED',
  'BOOKING_PENDING_APPROVAL',
  'BOOKING_REJECTED',
  'BOOKING_CANCELLED_CUSTOMER',
  'SCHEDULE_CANCELLED_WEATHER',
  'DEPARTURE_CONFIRMED',
  'PAYMENT_LINK',
  'REFUND_COMPLETED',
  // 사장님용
  'OWNER_NEW_BOOKING',
  'OWNER_APPROVAL_REMINDER',
  'OWNER_DECISION_REQUEST',
  'OWNER_PAYMENT_LINK_UNPAID',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const OUTBOX_TYPES = [
  'NOTIFY',
  'REFUND_EXECUTE',
  'PAYMENT_RECONCILE',
  'REALTIME_EMIT',
  'SCHEDULE_NOTIFICATION',
] as const;
export type OutboxType = (typeof OUTBOX_TYPES)[number];
