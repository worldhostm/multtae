'use client';
import { Suspense, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { BookingView } from '@multtae/api-client';
import { api, authFor } from '../../../../lib/api';
import { mmss, useCountdown } from '../../../../lib/clock';
import { Loading, PageHeader, QueryError } from '../../../components/ui';
import { BookingSummary } from '../../../components/booking-summary';
import { PaymentFlow, type ConfirmResult, type Prepared } from '../../../components/payment-flow';

export default function PayPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api.get<BookingView>(`/bookings/${id}`, authFor(id)) });
  const left = useCountdown(q.data?.status === 'PENDING_PAYMENT' || q.data?.status === 'HELD' ? q.data.holdExpiresAt : null);
  const prepare = useCallback(() => api.post<Prepared>(`/bookings/${id}/payments/prepare`, {}, authFor(id)), [id]);
  const confirm = useCallback((body: { paymentKey: string; orderId: string; amount: number }, key: string) => api.post<ConfirmResult>(`/bookings/${id}/payments/confirm`, body, { idempotencyKey: key, ...authFor(id) }), [id]);
  const poll = useCallback(() => api.get<BookingView>(`/bookings/${id}`, authFor(id)), [id]);
  const onDone = useCallback(() => router.replace(`/book/${id}/done`), [router, id]);
  if (q.isPending) return <main className="container pt-4"><Loading /></main>;
  if (q.isError) return <main className="container pt-4"><QueryError error={q.error} retry={q.refetch} /></main>;
  const b = q.data;
  if (['CONFIRMED', 'PENDING_APPROVAL', 'DEPARTURE_CONFIRMED'].includes(b.status)) { router.replace(`/book/${id}/done`); return null; }
  if (b.status === 'EXPIRED' || left === 0) return <main className="container space-y-4 pt-4"><PageHeader title="결제" /><div className="card space-y-3"><p className="text-lg font-bold">자리 확보 시간이 끝났어요</p><Link href={`/s/${b.business?.slug}/book`} className="inline-flex h-cta w-full items-center justify-center rounded-md bg-brand-primary font-bold text-brand-on-primary">날짜 다시 고르기</Link></div></main>;
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="결제" back={`/book/${id}/details`} right={left !== null && b.status !== 'PAYMENT_PROCESSING' && <span role="timer" className="rounded-full bg-status-few-left-bg px-3 py-1 text-sm font-bold text-status-few-left">자리 확보 {mmss(left)}</span>} />
      <BookingSummary b={b} />
      {b.confirmMode === 'APPROVAL' && <p className="text-sm text-neutral-600">이 업체는 사장님 승인 후 확정돼요. 기한 내 승인되지 않으면 전액 자동 환불됩니다.</p>}
      <Suspense fallback={<Loading rows={1} />}><PaymentFlow prepare={prepare} confirm={confirm} poll={poll} onDone={onDone} returnUrl={`/book/${id}/pay`} /></Suspense>
    </main>
  );
}
