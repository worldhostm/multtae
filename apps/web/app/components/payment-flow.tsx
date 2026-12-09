'use client';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@multtae/ui';
import { newIdempotencyKey, type BookingView } from '@multtae/api-client';
import { won } from '../../lib/format';
import { errMsg } from '../../lib/errors';

export interface Prepared { orderId: string; amount: number; clientKey: string; provider: 'fake' | 'toss'; orderName: string; customerName: string; bookingId: string; holdExpiresAt: string | null }
export interface ConfirmResult { status: 'DONE' | 'PROCESSING' | 'FAILED'; booking: BookingView; attemptId?: string; code?: string; message?: string }
type Props = { prepare: () => Promise<Prepared>; confirm: (body: { paymentKey: string; orderId: string; amount: number }, idempotencyKey: string) => Promise<ConfirmResult>; poll: () => Promise<BookingView>; onDone: (b: BookingView) => void; returnUrl: string };

declare global { interface Window { TossPayments?: (clientKey: string) => { payment: (o: { customerKey: string }) => { requestPayment: (o: Record<string, unknown>) => Promise<void> } } } }

/** 6.9 2단계 결제: prepare → (PG) → confirm. PROCESSING(202)이면 예약 상태를 폴링 */
export function PaymentFlow({ prepare, confirm, poll, onDone, returnUrl }: Props) {
  const sp = useSearchParams();
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [phase, setPhase] = useState<'idle' | 'confirming' | 'processing' | 'failed'>('idle');
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const runConfirm = async (body: { paymentKey: string; orderId: string; amount: number }) => {
    setPhase('confirming'); setError(null);
    // 같은 orderId 재시도는 같은 키로 (7.3). 새로고침을 넘기기 위해 sessionStorage
    const k = `mt.idem.${body.orderId}`; let key = sessionStorage.getItem(k); if (!key) { key = newIdempotencyKey(); sessionStorage.setItem(k, key); }
    try {
      const r = await confirm(body, key);
      if (r.status === 'DONE') return onDone(r.booking);
      if (r.status === 'FAILED') { setPhase('failed'); setError(r.message ?? '결제가 거절되었어요'); sessionStorage.removeItem(k); return; }
      setPhase('processing');
    } catch (e) { setPhase('failed'); setError(errMsg(e)); }
  };
  useEffect(() => {
    if (phase !== 'processing') return;
    const t = setInterval(async () => {
      try { const b = await poll(); if (b.status !== 'PAYMENT_PROCESSING' && b.status !== 'PENDING_PAYMENT' && b.status !== 'HELD') { clearInterval(t); onDone(b); } }
      catch { /* 다음 틱 */ }
    }, 3000);
    return () => clearInterval(t);
  }, [phase, poll, onDone]);

  // PG 리다이렉트 복귀 (toss successUrl: ?paymentKey&orderId&amount, failUrl: ?code&message)
  useEffect(() => {
    if (started.current) return; started.current = true;
    const pk = sp.get('paymentKey'), oid = sp.get('orderId'), amt = sp.get('amount');
    if (pk && oid && amt) { void runConfirm({ paymentKey: pk, orderId: oid, amount: Number(amt) }); return; }
    if (sp.get('code')) { setPhase('failed'); setError(sp.get('message') ?? '결제가 취소되었어요'); }
    prepare().then(setPrepared).catch((e) => setError(errMsg(e)));
  }, []);

  const payToss = async () => {
    if (!prepared) return;
    setError(null);
    if (!window.TossPayments) await new Promise<void>((ok, ng) => { const s = document.createElement('script'); s.src = 'https://js.tosspayments.com/v2/standard'; s.onload = () => ok(); s.onerror = () => ng(new Error('결제 모듈을 불러오지 못했어요')); document.head.appendChild(s); }).catch((e) => setError((e as Error).message));
    if (!window.TossPayments) return;
    const base = `${location.origin}${returnUrl}`;
    try { await window.TossPayments(prepared.clientKey).payment({ customerKey: prepared.bookingId }).requestPayment({ method: 'CARD', amount: { currency: 'KRW', value: prepared.amount }, orderId: prepared.orderId, orderName: prepared.orderName, customerName: prepared.customerName, successUrl: base, failUrl: base }); }
    catch (e) { setError((e as Error).message); }
  };
  const retry = async () => { setPhase('idle'); setError(null); try { setPrepared(await prepare()); } catch (e) { setError(errMsg(e)); } };

  if (phase === 'confirming' || phase === 'processing') return <div className="card space-y-2 text-center" aria-live="polite"><div className="mx-auto size-8 animate-spin rounded-full border-4 border-brand-primary border-t-transparent" /><p className="text-lg font-bold">{phase === 'processing' ? '결제 결과를 확인하고 있어요' : '결제를 확인하는 중이에요'}</p><p className="text-sm text-neutral-600">창을 닫아도 결과는 문자로 안내돼요. 중복 결제되지 않아요.</p></div>;
  return (
    <div className="space-y-4">
      {prepared && <div className="card row"><span>결제 금액</span><strong className="text-2xl">{won(prepared.amount)}</strong></div>}
      {error && <p role="alert" className="rounded-md bg-status-closing-bg px-3 py-2 text-status-closing">{error}</p>}
      {phase === 'failed' ? <Button onClick={retry}>다시 결제하기</Button> : prepared?.provider.toLowerCase() === 'toss' ? <Button onClick={payToss}>{won(prepared.amount)} 카드로 결제</Button> : prepared ? (
        <div className="space-y-2">
          <p className="rounded-md bg-status-few-left-bg px-3 py-2 text-sm text-status-few-left">테스트 결제(가짜 PG) 환경이에요. 실제 결제는 일어나지 않아요.</p>
          <Button onClick={() => runConfirm({ paymentKey: `fake_ok_${newIdempotencyKey()}`, orderId: prepared.orderId, amount: prepared.amount })}>{won(prepared.amount)} 테스트 결제 승인</Button>
          <div className="grid grid-cols-2 gap-2"><Button size="md" variant="secondary" onClick={() => runConfirm({ paymentKey: `fake_reject_${newIdempotencyKey()}`, orderId: prepared.orderId, amount: prepared.amount })}>거절 시뮬레이션</Button><Button size="md" variant="secondary" onClick={() => runConfirm({ paymentKey: `fake_timeout_${newIdempotencyKey()}`, orderId: prepared.orderId, amount: prepared.amount })}>응답 유실 시뮬레이션</Button></div>
        </div>
      ) : !error && <p className="text-neutral-600">결제 준비 중…</p>}
    </div>
  );
}
