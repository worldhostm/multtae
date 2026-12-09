export type GatewayPaymentStatus = 'READY' | 'IN_PROGRESS' | 'WAITING_FOR_DEPOSIT' | 'DONE' | 'CANCELED' | 'PARTIAL_CANCELED' | 'ABORTED' | 'EXPIRED' | 'NOT_FOUND';

export interface GatewayPayment {
  status: GatewayPaymentStatus;
  paymentKey?: string;
  orderId: string;
  totalAmount?: number;
  balanceAmount?: number;
  method?: string;
  approvedAt?: string;
  cancels?: { transactionKey: string; cancelAmount: number; cancelStatus: string; canceledAt?: string }[];
  raw: unknown;
}

export class GatewayTimeoutError extends Error {
  readonly kind = 'TIMEOUT' as const;
}
export class GatewayRejectedError extends Error {
  readonly kind = 'REJECTED' as const;
  constructor(readonly code: string, message: string, readonly raw?: unknown) {
    super(message);
  }
}

export interface PaymentGateway {
  readonly provider: 'FAKE' | 'TOSS';
  /** 승인. 거절은 GatewayRejectedError, 결과 불명은 GatewayTimeoutError */
  confirm(p: { paymentKey: string; orderId: string; amount: number; idempotencyKey: string }): Promise<GatewayPayment>;
  lookupByOrderId(orderId: string): Promise<GatewayPayment>;
  cancel(p: { paymentKey: string; cancelAmount: number; cancelReason: string; idempotencyKey: string }): Promise<GatewayPayment>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): { ok: boolean; reason?: string };
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
