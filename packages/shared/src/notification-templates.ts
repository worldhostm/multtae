import type { NotificationCategory, NotificationChannel, NotificationType } from './enums';

export interface TemplateVars {
  [k: string]: string | number | undefined;
}

export interface NotificationTemplate {
  type: NotificationType;
  category: NotificationCategory;
  /** 거래성(TRANSACTIONAL)만 1단계 발송. 광고성은 동의·야간 요건 확인 전 발송 금지 (9장) */
  kind: 'TRANSACTIONAL' | 'PROMOTIONAL';
  channels: readonly NotificationChannel[];
  title: (v: TemplateVars) => string;
  body: (v: TemplateVars) => string;
  /** 알림톡 검수용 정식 문구 (변수 #{...}) */
  alimtalk?: string;
}

const won = (n: unknown) => `${Number(n ?? 0).toLocaleString('ko-KR')}원`;

export const NOTIFICATION_TEMPLATES: Record<NotificationType, NotificationTemplate> = {
  BOOKING_CONFIRMED: {
    type: 'BOOKING_CONFIRMED', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'ALIMTALK', 'SMS'],
    title: () => '예약이 확정되었어요',
    body: (v) => `${v.businessName} ${v.date} ${v.departTime} 출조 ${v.partySize}명 예약(${v.bookingNo})이 확정되었습니다.`,
    alimtalk: '#{업체명} #{출조일} #{출항시각} 출조 #{인원}명 예약(#{예약번호})이 확정되었습니다.',
  },
  BOOKING_PENDING_APPROVAL: {
    type: 'BOOKING_PENDING_APPROVAL', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'ALIMTALK', 'SMS'],
    title: () => '사장님 승인을 기다리고 있어요',
    body: (v) => `${v.businessName} 예약(${v.bookingNo}) 결제가 완료되어 승인을 기다립니다. ${v.approvalDeadline}까지 승인되지 않으면 전액 환불됩니다.`,
    alimtalk: '#{업체명} 예약(#{예약번호}) 결제가 완료되어 승인을 기다립니다. #{승인기한}까지 승인되지 않으면 전액 환불됩니다.',
  },
  BOOKING_REJECTED: {
    type: 'BOOKING_REJECTED', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'ALIMTALK', 'SMS'],
    title: () => '예약이 승인되지 않았어요',
    body: (v) => `${v.businessName} 예약(${v.bookingNo})이 승인되지 않아 ${won(v.refundAmount)} 전액 환불을 진행합니다.`,
    alimtalk: '#{업체명} 예약(#{예약번호})이 승인되지 않아 #{환불금액}원 전액 환불을 진행합니다.',
  },
  BOOKING_CANCELLED_CUSTOMER: {
    type: 'BOOKING_CANCELLED_CUSTOMER', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'ALIMTALK', 'SMS'],
    title: () => '예약을 취소했어요',
    body: (v) => `예약(${v.bookingNo})이 취소되었습니다. 환불 예정 금액 ${won(v.refundAmount)}(${v.refundPct}%).`,
    alimtalk: '예약(#{예약번호})이 취소되었습니다. 환불 예정 금액 #{환불금액}원(#{환불률}%).',
  },
  SCHEDULE_CANCELLED_WEATHER: {
    type: 'SCHEDULE_CANCELLED_WEATHER', category: 'DEPARTURE', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'WEBPUSH', 'ALIMTALK', 'SMS'],
    title: () => '기상 악화로 출항이 취소되었어요',
    body: (v) => `${v.businessName} ${v.date} 출조가 기상으로 취소되었습니다. 결제 금액 ${won(v.refundAmount)}은 전액 환불됩니다.`,
    alimtalk: '#{업체명} #{출조일} 출조가 기상으로 취소되었습니다. 결제 금액 #{환불금액}원은 전액 환불됩니다.',
  },
  DEPARTURE_CONFIRMED: {
    type: 'DEPARTURE_CONFIRMED', category: 'DEPARTURE', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'WEBPUSH', 'ALIMTALK', 'SMS'],
    title: () => '내일 출항이 확정되었어요',
    body: (v) => `${v.businessName} ${v.date} ${v.departTime} 출항 확정. 집결 ${v.meetingPoint ?? '선착장'} ${v.meetingTime ?? ''}`.trim(),
    alimtalk: '#{업체명} #{출조일} #{출항시각} 출항이 확정되었습니다. 집결 장소 #{집결지} #{집결시각}',
  },
  PAYMENT_LINK: {
    type: 'PAYMENT_LINK', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['ALIMTALK', 'SMS'],
    title: () => '예약금 결제 링크',
    body: (v) => `${v.businessName} ${v.date} 출조 예약(${v.bookingNo}) 예약금 ${won(v.amount)} 결제: ${v.link} (${v.expiresAt}까지)`,
    alimtalk: '#{업체명} #{출조일} 출조 예약(#{예약번호}) 예약금 #{금액}원 결제: #{링크} (#{만료시각}까지)',
  },
  REFUND_COMPLETED: {
    type: 'REFUND_COMPLETED', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'ALIMTALK', 'SMS'],
    title: () => '환불이 완료되었어요',
    body: (v) => `예약(${v.bookingNo}) 환불 ${won(v.refundAmount)}이 처리되었습니다. 카드사 반영까지 3~5일 걸릴 수 있어요.`,
    alimtalk: '예약(#{예약번호}) 환불 #{환불금액}원이 처리되었습니다. 카드사 반영까지 3~5일 걸릴 수 있습니다.',
  },
  OWNER_NEW_BOOKING: {
    type: 'OWNER_NEW_BOOKING', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'WEBPUSH'],
    title: () => '새 예약',
    body: (v) => `${v.date} ${v.departTime} ${v.productName} ${v.partySize}명 (${v.status === 'PENDING_APPROVAL' ? '승인 필요' : '확정'})`,
  },
  OWNER_APPROVAL_REMINDER: {
    type: 'OWNER_APPROVAL_REMINDER', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'WEBPUSH', 'SMS'],
    title: () => '승인 대기 예약이 있어요',
    body: (v) => `예약(${v.bookingNo}) 승인 기한 ${v.approvalDeadline}. 기한이 지나면 자동 거절·전액 환불됩니다.`,
  },
  OWNER_DECISION_REQUEST: {
    type: 'OWNER_DECISION_REQUEST', category: 'DEPARTURE', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'WEBPUSH', 'SMS'],
    title: () => '내일 출항을 결정해 주세요',
    body: (v) => `${v.date} ${v.departTime} ${v.productName} 예약 ${v.partySize}명. 출항 확정 또는 기상 취소를 선택해 주세요.`,
  },
  OWNER_PAYMENT_LINK_UNPAID: {
    type: 'OWNER_PAYMENT_LINK_UNPAID', category: 'BOOKING', kind: 'TRANSACTIONAL',
    channels: ['INAPP', 'WEBPUSH'],
    title: () => '24시간 미결제 전화 예약',
    body: (v) => `${v.guestName} ${v.date} 예약(${v.bookingNo})이 아직 결제되지 않았습니다. 현장 결제로 바꾸거나 링크를 다시 보내세요.`,
  },
};

export function renderNotification(type: NotificationType, vars: TemplateVars) {
  const t = NOTIFICATION_TEMPLATES[type];
  return { title: t.title(vars), body: t.body(vars), channels: t.channels, category: t.category, kind: t.kind };
}
