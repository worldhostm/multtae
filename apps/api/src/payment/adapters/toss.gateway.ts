import { Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { GatewayRejectedError, GatewayTimeoutError, type GatewayPayment, type PaymentGateway } from './gateway.port';

const BASE = 'https://api.tosspayments.com';
const TIMEOUT_MS = 10_000;

/**
 * 토스페이먼츠 결제 API (승인·조회·취소·웹훅 서명). 테스트 키로 개발, 계약 후 라이브 키.
 * 참조: docs.tosspayments.com/reference (2026-12-09 확인)
 */
export class TossGateway implements PaymentGateway {
  readonly provider = 'TOSS' as const;
  private readonly log = new Logger('PG(toss)');
  private readonly auth: string;

  constructor(secretKey: string, private readonly webhookSecret?: string) {
    this.auth = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<any> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: { Authorization: this.auth, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new GatewayTimeoutError(`toss ${method} ${path}: ${(e as Error).message}`);
    } finally {
      clearTimeout(t);
    }
    const json: any = await res.json().catch(() => ({}));
    if (res.status >= 500) throw new GatewayTimeoutError(`toss ${res.status} ${json?.code ?? ''}`);
    if (!res.ok) throw new GatewayRejectedError(json?.code ?? `HTTP_${res.status}`, json?.message ?? 'PG 요청이 거절되었어요', json);
    return json;
  }

  private map(json: any): GatewayPayment {
    return {
      status: json?.status ?? 'NOT_FOUND', paymentKey: json?.paymentKey, orderId: json?.orderId, totalAmount: json?.totalAmount, balanceAmount: json?.balanceAmount,
      method: json?.method, approvedAt: json?.approvedAt, cancels: json?.cancels ?? [], raw: stripPii(json),
    };
  }

  async confirm(p: { paymentKey: string; orderId: string; amount: number; idempotencyKey: string }) {
    return this.map(await this.call('POST', '/v1/payments/confirm', { paymentKey: p.paymentKey, orderId: p.orderId, amount: p.amount }, p.idempotencyKey));
  }

  async lookupByOrderId(orderId: string) {
    try {
      return this.map(await this.call('GET', `/v1/payments/orders/${encodeURIComponent(orderId)}`));
    } catch (e) {
      if (e instanceof GatewayRejectedError && /NOT_FOUND/.test(e.code)) return { status: 'NOT_FOUND' as const, orderId, raw: null };
      throw e;
    }
  }

  async cancel(p: { paymentKey: string; cancelAmount: number; cancelReason: string; idempotencyKey: string }) {
    return this.map(await this.call('POST', `/v1/payments/${encodeURIComponent(p.paymentKey)}/cancel`, { cancelReason: p.cancelReason.slice(0, 200), cancelAmount: p.cancelAmount }, p.idempotencyKey));
  }

  /** 7.3: raw body + 전송 시각 + 서명 헤더. HMAC-SHA256("{payload}:{transmission-time}") 와 v1: 접두 base64 값 비교, 5분 재생 제한 */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    if (!this.webhookSecret) return { ok: false, reason: 'webhook secret not configured' };
    const sig = String(headers['tosspayments-webhook-signature'] ?? '');
    const time = String(headers['tosspayments-webhook-transmission-time'] ?? '');
    if (!sig || !time) return { ok: false, reason: 'missing signature headers' };
    const sent = Date.parse(time);
    if (Number.isNaN(sent) || Math.abs(Date.now() - sent) > 5 * 60_000) return { ok: false, reason: 'stale transmission time' };
    const expected = createHmac('sha256', this.webhookSecret).update(Buffer.concat([rawBody, Buffer.from(`:${time}`)])).digest();
    const candidates = sig.split(',').map((s) => s.trim()).filter((s) => s.startsWith('v1:')).map((s) => Buffer.from(s.slice(3), 'base64'));
    const ok = candidates.some((c) => c.length === expected.length && timingSafeEqual(c, expected));
    if (!ok) this.log.warn('webhook signature mismatch');
    return { ok, reason: ok ? undefined : 'signature mismatch' };
  }
}

/** 11.2: 원문 payload의 개인정보(카드번호·고객 정보 등)를 저장하지 않는다 */
export function stripPii(json: any) {
  if (!json || typeof json !== 'object') return json;
  const { card, virtualAccount, transfer, mobilePhone, giftCertificate, easyPay, receipt, checkout, customerKey, customerEmail, customerName, customerMobilePhone, ...rest } = json;
  return { ...rest, method: json.method, cardSummary: card ? { issuerCode: card.issuerCode, approveNo: card.approveNo, cardType: card.cardType } : undefined, easyPayProvider: easyPay?.provider };
}
