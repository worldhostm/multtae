import type { DepositMode } from './enums';

export interface PricingInput {
  pricePerPerson: number;
  partySize: number;
  depositMode: DepositMode;
  /** 0~100 */
  depositRate: number;
  /** 사장님 전화 예약에서 현장 결제를 선택한 경우 */
  onsite?: boolean;
}

export interface PricingResult {
  amountTotal: number;
  amountDeposit: number;
  amountOnsite: number;
}

/** 서버가 금액을 확정한다. 클라이언트 금액은 신뢰하지 않는다 (6.9). */
export function calcPricing(i: PricingInput): PricingResult {
  if (!Number.isInteger(i.pricePerPerson) || i.pricePerPerson < 0) throw new RangeError('pricePerPerson');
  if (!Number.isInteger(i.partySize) || i.partySize <= 0) throw new RangeError('partySize');
  if (!Number.isInteger(i.depositRate) || i.depositRate < 0 || i.depositRate > 100) throw new RangeError('depositRate');
  const amountTotal = i.pricePerPerson * i.partySize;
  if (i.onsite) return { amountTotal, amountDeposit: 0, amountOnsite: amountTotal };
  let amountDeposit: number;
  switch (i.depositMode) {
    case 'FULL':
      amountDeposit = amountTotal;
      break;
    case 'DEPOSIT_RATE':
      amountDeposit = Math.floor((amountTotal * i.depositRate) / 100);
      break;
    case 'ONSITE_ALLOWED':
      amountDeposit = Math.floor((amountTotal * i.depositRate) / 100);
      break;
  }
  return { amountTotal, amountDeposit, amountOnsite: amountTotal - amountDeposit };
}
