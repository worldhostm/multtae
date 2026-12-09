import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { stripPii, TossGateway } from './toss.gateway';

describe('TossGateway webhook signature (7.3)', () => {
  const secret = 'whsec_test';
  const gw = new TossGateway('test_sk', secret);
  const body = Buffer.from(JSON.stringify({ eventType: 'PAYMENT_STATUS_CHANGED', data: { orderId: 'o1' } }));
  const sign = (time: string) => `v1:${createHmac('sha256', secret).update(Buffer.concat([body, Buffer.from(`:${time}`)])).digest('base64')}`;

  it('accepts a valid signature within 5 minutes', () => {
    const time = new Date().toISOString();
    expect(gw.verifyWebhook(body, { 'tosspayments-webhook-signature': sign(time), 'tosspayments-webhook-transmission-time': time }).ok).toBe(true);
  });
  it('rejects tampered body, stale time and missing headers', () => {
    const time = new Date().toISOString();
    expect(gw.verifyWebhook(Buffer.from('{}'), { 'tosspayments-webhook-signature': sign(time), 'tosspayments-webhook-transmission-time': time }).ok).toBe(false);
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    expect(gw.verifyWebhook(body, { 'tosspayments-webhook-signature': sign(old), 'tosspayments-webhook-transmission-time': old }).ok).toBe(false);
    expect(gw.verifyWebhook(body, {}).ok).toBe(false);
    expect(new TossGateway('k').verifyWebhook(body, {}).ok).toBe(false);
  });
  it('stripPii removes card/customer fields (11.2)', () => {
    const r = stripPii({ paymentKey: 'p', card: { number: '1234****', issuerCode: '11', approveNo: '1' }, customerMobilePhone: '010', easyPay: { provider: '토스페이' } });
    expect(r.card).toBeUndefined();
    expect(r.customerMobilePhone).toBeUndefined();
    expect(r.cardSummary.issuerCode).toBe('11');
    expect(r.easyPayProvider).toBe('토스페이');
  });
});
