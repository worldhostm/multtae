'use client';
import { Suspense, useCallback, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BookingStatusBadge } from '@multtae/ui';
import type { BookingView } from '@multtae/api-client';
import { api } from '../../../lib/api';
import { dateLabel, kstDateTime, kstTime, won } from '../../../lib/format';
import { errCode } from '../../../lib/errors';
import { Loading, PageHeader, QueryError } from '../../components/ui';
import { PaymentFlow, type ConfirmResult, type Prepared } from '../../components/payment-flow';

interface LinkInfo { bookingId: string; bookingNo: string; status: string; guestName: string | null; partySize: number; amountDeposit: number; amountPaid: number; business: { name: string; phone: string }; schedule: { date: string; departAt: string; productName: string }; expiresAt: string }

/** 6.7 전화 예약 결제 링크. 토큰만으로 접근, 개인정보는 최소 표시 */
export default function PayLinkPage() {
  const { token } = useParams<{ token: string }>();
  const [done, setDone] = useState<BookingView | null>(null);
  const q = useQuery({ queryKey: ['paylink', token], queryFn: () => api.get<LinkInfo>(`/pay/${token}`), retry: false });
  const prepare = useCallback(() => api.post<Prepared>(`/pay/${token}/prepare`, {}), [token]);
  const confirm = useCallback((body: { paymentKey: string; orderId: string; amount: number }, key: string) => api.post<ConfirmResult>(`/pay/${token}/confirm`, body, { idempotencyKey: key }), [token]);
  const poll = useCallback(async () => { const i = await api.get<LinkInfo>(`/pay/${token}`); return { status: i.status } as BookingView; }, [token]);
  if (q.isPending) return <main className="container pt-4"><Loading /></main>;
  if (q.isError) return <main className="container space-y-3 pt-4"><PageHeader title="결제" /><QueryError error={q.error} />{errCode(q.error) === 'PAYMENT_LINK_INVALID' && <p className="text-sm text-neutral-600">이미 결제되었거나 24시간이 지나 링크가 만료되었어요. 업체에 연락하면 새 링크를 받을 수 있어요.</p>}</main>;
  const i = q.data;
  const paid = done ?? (i.status !== 'PENDING_PAYMENT' && i.status !== 'HELD' ? { status: i.status } : null);
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title={`${i.business.name} 결제`} />
      <section className="card space-y-1">
        <div className="row"><strong className="text-lg">{i.schedule.productName}</strong><BookingStatusBadge status={paid?.status ?? i.status} /></div>
        <p>{dateLabel(i.schedule.date)} {kstTime(i.schedule.departAt)} 출항 · {i.partySize}명</p>
        <p className="text-sm text-neutral-600">{i.guestName ? `${i.guestName.slice(0, 1)}*님 · ` : ''}예약번호 {i.bookingNo}</p>
      </section>
      {paid ? <section className="card space-y-2 text-center"><p className="text-2xl font-bold">{paid.status === 'CONFIRMED' ? '결제가 완료되어 예약이 확정되었어요' : paid.status === 'PENDING_APPROVAL' ? '결제 완료 · 사장님 승인 대기 중' : '이미 처리된 예약이에요'}</p><p className="text-sm text-neutral-600">안내 문자를 확인해 주세요. 문의 <a href={`tel:${i.business.phone}`} className="underline">{i.business.phone}</a></p></section> : (
        <>
          <p className="text-sm text-neutral-600">{kstDateTime(i.expiresAt)}까지 결제해 주세요. 그 전까지 자리는 확보되어 있어요.</p>
          <Suspense fallback={<Loading rows={1} />}><PaymentFlow prepare={prepare} confirm={confirm} poll={poll} onDone={setDone} returnUrl={`/pay/${token}`} /></Suspense>
          <p className="text-xs text-neutral-400">결제 금액 {won(i.amountDeposit - i.amountPaid)} · 이 링크는 본인만 사용해 주세요</p>
        </>
      )}
    </main>
  );
}
