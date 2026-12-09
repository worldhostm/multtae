import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, EmptyState, BookingStatusBadge } from '@multtae/ui';
import { api } from '../lib/api';
import type { BookingView } from '../lib/types';
import { dateLabel, kstTime, maskPhone, PAYMENT_METHOD_LABEL, won } from '../lib/format';
import { useBookingAction } from '../lib/actions';
import { BookingCard } from '../components/booking-card';
import { ConfirmDialog, Loading, PageHeader, QueryError } from '../components/ui';
import { useDesktop } from '../components/shell';
import BookingDetailPage from './booking-detail';

const CHIPS = [
  { v: '', label: '전체' }, { v: 'PENDING_APPROVAL', label: '승인 대기' }, { v: 'CONFIRMED,DEPARTURE_CONFIRMED', label: '확정' }, { v: 'PAYMENT_PROCESSING,HELD,PENDING_PAYMENT', label: '진행 중' },
  { v: 'CANCELLED_CUSTOMER,CANCELLED_BUSINESS,EXPIRED', label: '취소·만료' }, { v: 'COMPLETED,NO_SHOW', label: '완료' },
];

export default function BookingsPage() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [from, setFrom] = useState(sp.get('from') ?? '');
  const [to, setTo] = useState(sp.get('to') ?? '');
  const desktop = useDesktop();
  const nav = useNavigate();
  const [selected, setSelected] = useState<string | null>(null);
  const act = useBookingAction();
  const [reject, setReject] = useState<string | null>(null);

  const query = useInfiniteQuery({
    queryKey: ['bookings', { status, q: sp.get('q') ?? '', from: sp.get('from') ?? '', to: sp.get('to') ?? '' }],
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      if (status) p.set('status', status);
      if (sp.get('q')) p.set('q', sp.get('q')!);
      if (sp.get('from')) p.set('from', sp.get('from')!);
      if (sp.get('to')) p.set('to', sp.get('to')!);
      if (pageParam) p.set('cursor', pageParam);
      p.set('limit', '20');
      return api.get<{ items: BookingView[]; nextCursor: string | null }>(`/owner/bookings?${p}`);
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  let items = query.data?.pages.flatMap((p) => p.items) ?? [];
  if (sp.get('paymentMethod')) items = items.filter((b) => b.paymentMethod === sp.get('paymentMethod'));
  const apply = () => { const n = new URLSearchParams(sp); for (const [k, v] of [['q', q], ['from', from], ['to', to]] as const) { if (v) n.set(k, v); else n.delete(k); } setSp(n); };

  const actions = (b: BookingView) => b.status === 'PENDING_APPROVAL' ? (<>
    <Button size="md" variant="secondary" onClick={() => setReject(b.id)}>거절</Button>
    <Button size="md" onClick={() => act.mutate({ id: b.id, action: 'approve' })} loading={act.isPending && act.variables?.id === b.id}>승인</Button>
  </>) : undefined;

  return (
    <div>
      <PageHeader title="예약" right={<Button size="md" className="!w-auto" onClick={() => nav('/quick-booking')}>전화 예약</Button>} />
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="tablist">
        {CHIPS.map((c) => <button key={c.v} type="button" role="tab" aria-pressed={status === c.v} className="chip shrink-0" onClick={() => { const n = new URLSearchParams(sp); if (c.v) n.set('status', c.v); else n.delete('status'); setSp(n); }}>{c.label}</button>)}
      </div>
      <form className="mb-4 grid gap-2 md:grid-cols-[1fr_auto_auto_auto]" onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <input placeholder="이름·전화·예약번호 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="검색" />
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="시작일" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="종료일" />
        <Button type="submit" size="md" variant="secondary">조회</Button>
      </form>
      {query.isPending ? <Loading /> : query.isError ? <QueryError error={query.error} retry={query.refetch} /> : items.length === 0 ? (
        <EmptyState reason="조건에 맞는 예약이 없어요" action={<Button size="md" className="!w-auto" onClick={() => nav('/quick-booking')}>전화 예약 기록하기</Button>} />
      ) : desktop ? (
        <div className="grid grid-cols-[1fr_400px] gap-4">
          <table className="card w-full border-collapse p-0 text-base">
            <thead className="text-left text-sm text-neutral-600"><tr><th className="p-3">상태</th><th className="p-3">예약자</th><th className="p-3">출조</th><th className="p-3">인원</th><th className="p-3">결제</th></tr></thead>
            <tbody>
              {items.map((b) => (
                <tr key={b.id} onClick={() => setSelected(b.id)} className={`cursor-pointer border-t border-neutral-100 hover:bg-neutral-50 ${selected === b.id ? 'bg-neutral-50' : ''}`}>
                  <td className="p-3"><BookingStatusBadge status={b.status} /></td>
                  <td className="p-3"><div className="font-semibold">{b.guestName}</div><div className="text-xs text-neutral-600">{maskPhone(b.guestPhone)} · {b.bookingNo}</div></td>
                  <td className="p-3">{b.schedule ? `${dateLabel(b.schedule.date)} ${kstTime(b.schedule.departAt)} ${b.schedule.productName}` : '-'}</td>
                  <td className="p-3">{b.partySize}명</td>
                  <td className="p-3">{PAYMENT_METHOD_LABEL[b.paymentMethod]}<div className="text-xs text-neutral-600">{won(b.amounts.paid)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
          <aside className="card self-start">{selected ? <BookingDetailPage idOverride={selected} embedded /> : <EmptyState reason="예약을 선택하면 상세가 여기에 표시돼요" />}</aside>
        </div>
      ) : (
        <div className="space-y-2">{items.map((b) => <BookingCard key={b.id} b={b} actions={actions(b)} />)}</div>
      )}
      {query.hasNextPage && <Button variant="secondary" size="md" className="mt-4" loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>더 보기</Button>}
      <ConfirmDialog open={!!reject} title="예약을 거절할까요?" body="결제된 금액은 전액 환불되고 고객에게 알림이 갑니다." confirmLabel="거절하고 전액 환불" danger loading={act.isPending} onClose={() => setReject(null)}
        onConfirm={() => reject && act.mutate({ id: reject, action: 'reject', body: { reasonCode: 'FULL' } }, { onSuccess: () => setReject(null) })} />
    </div>
  );
}
