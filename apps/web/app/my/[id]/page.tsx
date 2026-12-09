'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookingStatusBadge, Button } from '@multtae/ui';
import { newIdempotencyKey, type BookingView } from '@multtae/api-client';
import { api, authFor } from '../../../lib/api';
import { kstDateTime, won } from '../../../lib/format';
import { errCode, errMsg } from '../../../lib/errors';
import { useBookingRealtime } from '../../../lib/socket';
import { ConfirmDialog, Loading, PageHeader, PolicyTable, QueryError } from '../../components/ui';
import { BookingSummary } from '../../components/booking-summary';

interface Quote { quoteId: string; refundPct: number; refundAmount: number; daysBefore: number; amountPaid: number; cancellable: { ok: boolean; reason?: string }; calculatedAt: string }
const CANCEL_BLOCK: Record<string, string> = { PAYMENT_PROCESSING: '결제 확인 중에는 취소할 수 없어요. 잠시 후 다시 시도해 주세요', DEPARTED: '출항 시각이 지나 취소할 수 없어요' };

export default function MyBookingPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api.get<BookingView>(`/bookings/${id}`, authFor(id)) });
  useBookingRealtime(id, () => void qc.invalidateQueries({ queryKey: ['booking', id] }));
  const [open, setOpen] = useState(false);
  const quote = useQuery({ queryKey: ['refund-preview', id], queryFn: () => api.get<Quote>(`/bookings/${id}/refund-preview`, authFor(id)), enabled: open, staleTime: 0 });
  const cancel = useMutation({
    mutationFn: (qt: Quote) => api.post<BookingView>(`/bookings/${id}/cancel`, { quoteId: qt.quoteId, expectedRefundAmount: qt.refundAmount }, { idempotencyKey: newIdempotencyKey(), ...authFor(id) }),
    onSuccess: () => { setOpen(false); void qc.invalidateQueries({ queryKey: ['booking', id] }); void qc.invalidateQueries({ queryKey: ['my-bookings'] }); },
    onError: (e) => { if (errCode(e) === 'REFUND_MISMATCH') void quote.refetch(); },
  });
  if (q.isPending) return <main className="container pt-4"><Loading /></main>;
  if (q.isError) return <main className="container space-y-3 pt-4"><QueryError error={q.error} retry={q.refetch} /><Link href="/my/lookup" className="block text-sm underline">예약번호로 다시 인증하기</Link></main>;
  const b = q.data;
  const active = ['HELD', 'PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].includes(b.status);
  const refundDone = (b.refunds ?? []).filter((r) => r.status === 'DONE').reduce((s, r) => s + r.amount, 0);
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="예약 상세" back="/my" />
      <section className="card row"><div><div className="font-mono text-sm text-neutral-600">{b.bookingNo}</div><div className="text-sm text-neutral-600">{kstDateTime(b.createdAt)} 예약</div></div><BookingStatusBadge status={b.status} /></section>
      <BookingSummary b={b} />
      {(b.status === 'HELD' || b.status === 'PENDING_PAYMENT') && <Link href={`/book/${id}/pay`} className="inline-flex h-cta w-full items-center justify-center rounded-md bg-brand-primary font-bold text-brand-on-primary">결제 이어서 하기</Link>}
      {b.status === 'PENDING_APPROVAL' && b.approvalExpiresAt && <p className="rounded-md bg-status-few-left-bg px-3 py-2 text-sm text-status-few-left">{kstDateTime(b.approvalExpiresAt)}까지 사장님이 승인하지 않으면 전액 자동 환불돼요.</p>}
      {b.schedule?.status === 'CANCELLED_WEATHER' && <p className="rounded-md bg-status-closing-bg px-3 py-2 text-sm text-status-closing">기상 악화로 출항이 취소되었어요. 결제액은 전액 환불됩니다.</p>}
      <section className="card space-y-1 text-sm">
        <div className="row"><span>총 금액</span><span>{won(b.amounts.total)}</span></div>
        <div className="row"><span>결제됨</span><span>{won(b.amounts.paid)}</span></div>
        {b.amounts.onsite > 0 && <div className="row"><span>현장 결제</span><span>{won(b.amounts.onsite)}</span></div>}
        {(b.refunds ?? []).length > 0 && <div className="row text-status-available"><span>환불 {refundDone < b.amounts.refunded ? '(처리 중)' : '완료'}</span><span>{won(b.amounts.refunded)}</span></div>}
        {b.cancel && <p className="pt-1 text-neutral-600">취소 {kstDateTime(b.cancel.at)} · {b.cancel.reason}{b.cancel.note ? ` · ${b.cancel.note}` : ''}</p>}
      </section>
      {b.passengers && b.passengers.length > 0 && <section className="card"><h3 className="mb-1 text-base font-bold">탑승자</h3><ul className="text-sm">{b.passengers.map((p) => <li key={p.id}>{p.name}{p.isLeader ? ' (대표)' : ''}{p.phone ? ` · ${p.phone}` : ''}</li>)}</ul></section>}
      <section className="card"><PolicyTable rules={b.policy.rules} /></section>
      {b.business && <section className="card space-y-1"><h3 className="text-base font-bold">{b.business.name}</h3>{b.business.meetingPoint?.name && <p className="text-sm">집결 {b.business.meetingPoint.name}{b.business.meetingPoint.note ? ` · ${b.business.meetingPoint.note}` : ''}</p>}<a href={`tel:${b.business.phone}`} className="inline-flex min-h-touch items-center font-semibold text-brand-primary underline">업체에 전화 {b.business.phone}</a></section>}
      {active && <Button variant="ghost" size="md" onClick={() => setOpen(true)}>예약 취소</Button>}
      <ConfirmDialog open={open} onClose={() => setOpen(false)} title="예약을 취소할까요?" danger confirmLabel={quote.data?.cancellable.ok ? `취소하고 ${won(quote.data.refundAmount)} 환불받기` : '취소 불가'} loading={cancel.isPending} onConfirm={() => quote.data?.cancellable.ok && cancel.mutate(quote.data)}
        body={quote.isPending ? <p>환불 금액을 계산하고 있어요…</p> : quote.isError ? <p className="text-status-closing">{errMsg(quote.error)}</p> : quote.data ? (
          <div className="space-y-2">
            {!quote.data.cancellable.ok ? <p className="text-status-closing">{CANCEL_BLOCK[quote.data.cancellable.reason ?? ''] ?? '지금은 취소할 수 없어요'}</p> : (
              <><p>출항 <strong>{quote.data.daysBefore}일 전</strong> 취소 · 규정상 <strong>{quote.data.refundPct}%</strong> 환불</p><p className="text-2xl font-bold text-neutral-900">{won(quote.data.refundAmount)} <span className="text-sm font-normal text-neutral-600">/ 결제 {won(quote.data.amountPaid)}</span></p><p className="text-xs">환불은 결제 수단으로 보통 3~5영업일 내 처리돼요. 취소 후에는 되돌릴 수 없어요.</p></>
            )}
            {cancel.isError && <p role="alert" className="text-status-closing">{errMsg(cancel.error)}</p>}
          </div>
        ) : null} />
    </main>
  );
}
