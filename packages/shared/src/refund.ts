import { kstCalendarDaysBetween } from './time';

export interface CancellationRule {
  /** 출항일 기준 며칠 전까지 (0 = 당일) */
  days_before: number;
  /** 환불 비율 0~100 */
  refund_pct: number;
}

export type RefundBasis = 'CUSTOMER' | 'BUSINESS';

export interface RefundInput {
  /** 정책 스냅샷 규칙 */
  rules: readonly CancellationRule[];
  /** 출항(체크인) 시각 */
  departAt: Date;
  /** 취소 시각 */
  cancelledAt: Date;
  /** 실제 기수납액(원) */
  amountPaid: number;
  /** 기환불액(원, 요청·진행·불명 포함) */
  amountRefunded?: number;
  /** CUSTOMER: 규칙 적용·원 단위 내림 / BUSINESS: 기수납액 전액 */
  basis: RefundBasis;
}

export interface RefundResult {
  refundPct: number;
  /** 이번에 환불할 금액. 0 이상, 환불 가능 잔액 이하 */
  refundAmount: number;
  appliedRule: CancellationRule | null;
  daysBefore: number;
  refundableBalance: number;
}

export class InvalidPolicyError extends Error {
  readonly code = 'INVALID_POLICY' as const;
}

/** 규칙 검증: 비어 있지 않고, pct 0~100, days_before 0 이상 정수, 0일 규칙 포함 */
export function validateRules(rules: readonly CancellationRule[]): boolean {
  if (!Array.isArray(rules) || rules.length === 0) return false;
  for (const r of rules) {
    if (!Number.isInteger(r.days_before) || r.days_before < 0) return false;
    if (!Number.isInteger(r.refund_pct) || r.refund_pct < 0 || r.refund_pct > 100) return false;
  }
  return rules.some((r) => r.days_before === 0);
}

export function sortRules(rules: readonly CancellationRule[]): CancellationRule[] {
  return [...rules].sort((a, b) => b.days_before - a.days_before);
}

/**
 * 기획서 6.4. 규칙은 days_before 내림차순으로 정렬하고,
 * 첫 번째로 (출항일 - 취소일) >= days_before 인 규칙의 refund_pct를 적용한다.
 * 날짜 차이는 Asia/Seoul 달력 날짜 기준.
 */
export function calcRefund(input: RefundInput): RefundResult {
  const amountPaid = Math.max(0, Math.trunc(input.amountPaid));
  const amountRefunded = Math.max(0, Math.trunc(input.amountRefunded ?? 0));
  const refundableBalance = Math.max(0, amountPaid - amountRefunded);
  const daysBefore = kstCalendarDaysBetween(input.cancelledAt, input.departAt);

  if (input.basis === 'BUSINESS') {
    return {
      refundPct: 100,
      refundAmount: refundableBalance, // 절사 없음
      appliedRule: null,
      daysBefore,
      refundableBalance,
    };
  }

  if (!validateRules(input.rules)) {
    throw new InvalidPolicyError('cancellation policy has no valid rules');
  }
  const sorted = sortRules(input.rules);
  const applied = sorted.find((r) => daysBefore >= r.days_before) ?? null;
  if (!applied) {
    // daysBefore < 0 (출항 이후) 등: 0% 처리
    return { refundPct: 0, refundAmount: 0, appliedRule: null, daysBefore, refundableBalance };
  }
  const gross = Math.floor((amountPaid * applied.refund_pct) / 100);
  const refundAmount = Math.min(Math.max(0, gross - amountRefunded), refundableBalance);
  return { refundPct: applied.refund_pct, refundAmount, appliedRule: applied, daysBefore, refundableBalance };
}

/** 미리보기 서명용 안정 문자열 (서버가 quote 비교에 사용) */
export function refundQuoteFingerprint(r: RefundResult, policyVersion: number): string {
  return `${policyVersion}:${r.refundPct}:${r.refundAmount}:${r.daysBefore}`;
}
