import { ApiClientError } from '@multtae/api-client';

const MESSAGES: Record<string, string> = {
  SEAT_CONFLICT: '방금 다른 분이 먼저 예약했어요',
  SCHEDULE_NOT_OPEN: '예약을 받을 수 없는 일정이에요',
  INVALID_TRANSITION: '지금 상태에서는 할 수 없는 작업이에요',
  VERSION_CONFLICT: '다른 곳에서 먼저 변경되었어요. 새로 고친 뒤 다시 시도해 주세요',
  SCHEDULE_VERSION_CONFLICT: '미리보기 이후 예약이 바뀌었어요. 다시 확인해 주세요',
  DECISION_BLOCKED: '승인 대기·결제 확인 중인 예약을 먼저 처리해 주세요',
  PAYMENT_PROCESSING: '결제 결과를 확인하는 중이에요. 잠시 후 다시 시도해 주세요',
  IDEMPOTENCY_IN_PROGRESS: '같은 요청이 처리 중이에요. 잠시 후 다시 확인해 주세요',
  IDEMPOTENCY_CONFLICT: '같은 요청 키로 다른 내용이 처리되었어요. 화면을 새로 고쳐 주세요',
  FORBIDDEN: '권한이 없어요',
  UNAUTHORIZED: '로그인이 필요해요',
  NOT_FOUND: '찾을 수 없어요',
  VALIDATION: '입력값을 확인해 주세요',
  INVALID_POLICY: '유효한 환불 규정이 없어요. 설정에서 규정을 확인해 주세요',
  OTP_RATE_LIMITED: '인증번호 요청이 너무 많아요. 잠시 후 다시 시도해 주세요',
  PHONE_VERIFY_INVALID: '인증번호가 올바르지 않아요',
  PHONE_VERIFY_LOCKED: '인증 시도 횟수를 초과했어요. 인증번호를 다시 요청해 주세요',
  RETRYABLE: '연결이 불안정해요 · 다시 시도',
};

export function errMsg(e: unknown): string {
  if (e instanceof ApiClientError) {
    if (e.status >= 500) return MESSAGES.RETRYABLE!;
    const issues = (e.details as any)?.issues as { path: string; message: string }[] | undefined;
    if (e.code === 'VALIDATION' && issues?.length) return issues.map((i) => `${i.path}: ${i.message}`).join(', ');
    return e.body?.message || MESSAGES[e.code] || `오류가 발생했어요 (${e.code})`;
  }
  if (e instanceof TypeError) return MESSAGES.RETRYABLE!;
  return (e as Error)?.message ?? '알 수 없는 오류';
}
export function errCode(e: unknown): string | undefined {
  return e instanceof ApiClientError ? e.code : undefined;
}
export function errDetails<T = any>(e: unknown): T | undefined {
  return e instanceof ApiClientError ? (e.details as T) : undefined;
}
