import { Logger } from '@nestjs/common';
import { GatewayRejectedError, GatewayTimeoutError, type GatewayPayment, type PaymentGateway } from './gateway.port';

/**
 * local/test 전용 가짜 PG. paymentKey 접두사로 장애를 주입한다 (12장 결제 장애 테스트).
 *  - fake_ok_*            즉시 승인
 *  - fake_reject_*        승인 거절
 *  - fake_timeout_*       승인은 PG에서 성공했지만 응답 유실(타임아웃)
 *  - fake_timeout_fail_*  응답 유실 + 실제로도 미승인
 *  - fake_cancel_timeout_* 취소 요청 응답 유실(실제 취소는 성공)
 */
export class FakeGateway implements PaymentGateway {
  readonly provider = 'FAKE' as const;
  private readonly log = new Logger('PG(fake)');
  private readonly store = new Map<string, GatewayPayment>();
  private readonly idem = new Map<string, GatewayPayment>();

  async confirm(p: { paymentKey: string; orderId: string; amount: number; idempotencyKey: string }): Promise<GatewayPayment> {
    const cached = this.idem.get(p.idempotencyKey);
    if (cached) return cached;
    if (p.paymentKey.startsWith('fake_reject_')) throw new GatewayRejectedError('REJECT_CARD_COMPANY', '카드사 승인 거절(가짜)');
    if (p.paymentKey.startsWith('fake_timeout_fail_')) throw new GatewayTimeoutError('fake timeout (not approved)');
    const payment: GatewayPayment = {
      status: 'DONE', paymentKey: p.paymentKey, orderId: p.orderId, totalAmount: p.amount, balanceAmount: p.amount, method: '카드',
      approvedAt: new Date().toISOString(), cancels: [], raw: { fake: true },
    };
    this.store.set(p.orderId, payment);
    this.idem.set(p.idempotencyKey, payment);
    this.log.log(`confirm ${p.orderId} ${p.amount}원`);
    if (p.paymentKey.startsWith('fake_timeout_')) throw new GatewayTimeoutError('fake timeout (approved on PG side)');
    return payment;
  }

  async lookupByOrderId(orderId: string): Promise<GatewayPayment> {
    return this.store.get(orderId) ?? { status: 'NOT_FOUND', orderId, raw: null };
  }

  async cancel(p: { paymentKey: string; cancelAmount: number; cancelReason: string; idempotencyKey: string }): Promise<GatewayPayment> {
    const cached = this.idem.get(p.idempotencyKey);
    if (cached) return cached;
    let payment = [...this.store.values()].find((x) => x.paymentKey === p.paymentKey);
    if (!payment && p.paymentKey.startsWith('fake_ok_seed_')) {
      // 시드 데이터의 결제는 프로세스 메모리에 없으므로 승인된 것으로 간주한다 (local 전용)
      payment = { status: 'DONE', paymentKey: p.paymentKey, orderId: `unknown:${p.paymentKey}`, totalAmount: p.cancelAmount, balanceAmount: p.cancelAmount, cancels: [], raw: { fake: true, seeded: true } };
      this.store.set(payment.orderId, payment);
    }
    if (!payment) throw new GatewayRejectedError('NOT_FOUND_PAYMENT', '결제를 찾을 수 없어요');
    if ((payment.balanceAmount ?? 0) < p.cancelAmount) throw new GatewayRejectedError('EXCEED_CANCEL_AMOUNT', '취소 가능 금액 초과');
    payment.balanceAmount = (payment.balanceAmount ?? 0) - p.cancelAmount;
    payment.cancels = [...(payment.cancels ?? []), { transactionKey: `fake_tx_${p.idempotencyKey.slice(0, 8)}`, cancelAmount: p.cancelAmount, cancelStatus: 'DONE', canceledAt: new Date().toISOString() }];
    payment.status = payment.balanceAmount === 0 ? 'CANCELED' : 'PARTIAL_CANCELED';
    this.idem.set(p.idempotencyKey, payment);
    this.log.log(`cancel ${payment.orderId} ${p.cancelAmount}원 → balance ${payment.balanceAmount}`);
    if (p.paymentKey.startsWith('fake_cancel_timeout_')) throw new GatewayTimeoutError('fake cancel timeout');
    return payment;
  }

  verifyWebhook() {
    return { ok: true };
  }

  /** 테스트 보조 */
  _seedApproved(orderId: string, paymentKey: string, amount: number) {
    this.store.set(orderId, { status: 'DONE', paymentKey, orderId, totalAmount: amount, balanceAmount: amount, approvedAt: new Date().toISOString(), cancels: [], raw: { fake: true } });
  }
}
