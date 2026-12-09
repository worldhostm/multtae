import type { ReactNode } from 'react';

/** 14.3 상태 배지: 색 + 글자 조합 (색만으로 구분하지 않는다) */
export type DisplayState = 'available' | 'few-left' | 'closing' | 'closed' | 'suspended' | 'weather-cancel' | 'departure-ok';

export const BOOKING_STATUS_LABEL: Record<string, string> = {
  HELD: '자리 확보 중', PENDING_PAYMENT: '결제 대기', PAYMENT_PROCESSING: '결제 확인 중', PENDING_APPROVAL: '승인 대기', CONFIRMED: '확정',
  DEPARTURE_CONFIRMED: '출항 확정', COMPLETED: '이용 완료', NO_SHOW: '노쇼', EXPIRED: '만료', CANCELLED_CUSTOMER: '취소', CANCELLED_BUSINESS: '업체 취소',
};
export const SCHEDULE_STATUS_LABEL: Record<string, string> = {
  OPEN: '예약 가능', CLOSED: '마감', SUSPENDED: '휴항', DEPARTURE_CONFIRMED: '출항 확정', CANCELLED_WEATHER: '기상 취소', CANCELLED_BUSINESS: '업체 취소', DONE: '종료',
};

const STATE_CLASS: Record<DisplayState, string> = {
  'available': 'bg-status-available-bg text-status-available',
  'few-left': 'bg-status-few-left-bg text-status-few-left',
  'closing': 'bg-status-closing-bg text-status-closing',
  'closed': 'bg-status-closed-bg text-status-closed',
  'suspended': 'bg-status-closed-bg text-status-suspended [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgba(0,0,0,.06)_6px_12px)]',
  'weather-cancel': 'bg-status-closing-bg text-status-weather-cancel',
  'departure-ok': 'bg-status-available-bg text-status-departure-ok',
};
const BOOKING_STATE: Record<string, DisplayState> = {
  HELD: 'few-left', PENDING_PAYMENT: 'few-left', PAYMENT_PROCESSING: 'few-left', PENDING_APPROVAL: 'few-left', CONFIRMED: 'available', DEPARTURE_CONFIRMED: 'departure-ok',
  COMPLETED: 'closed', NO_SHOW: 'closed', EXPIRED: 'closed', CANCELLED_CUSTOMER: 'closed', CANCELLED_BUSINESS: 'weather-cancel',
};

export function Badge({ state, children, className = '' }: { state: DisplayState; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-semibold leading-none ${STATE_CLASS[state]} ${className}`}>{children}</span>;
}

export function BookingStatusBadge({ status }: { status: string }) {
  return <Badge state={BOOKING_STATE[status] ?? 'closed'}>{BOOKING_STATUS_LABEL[status] ?? status}</Badge>;
}

export function RemainingBadge({ remaining, display }: { remaining: number; display: DisplayState }) {
  const label = display === 'available' ? `${remaining}자리 남음` : display === 'few-left' ? `마감 임박 · ${remaining}자리` : display === 'closed' ? '마감' : display === 'suspended' ? '휴항' : display === 'weather-cancel' ? '기상 취소' : display === 'departure-ok' ? '출항 확정' : '마감';
  return <Badge state={display}>{label}</Badge>;
}
