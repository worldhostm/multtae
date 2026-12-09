import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, BookingStatusBadge, BOOKING_STATUS_LABEL } from '@multtae/ui';
import { api } from '../lib/api';
import type { BookingView } from '../lib/types';
import { dateLabel, kstDateTime, kstTime, maskPhone, PAYMENT_METHOD_LABEL, SOURCE_LABEL, won } from '../lib/format';
import { useBookingAction } from '../lib/actions';
import { errCode, errMsg } from '../lib/errors';
import { ConfirmDialog, Field, Loading, PageHeader, QueryError, Stat, Stepper } from '../components/ui';

export default function BookingDetailPage({ idOverride, embedded }: { idOverride?: string; embedded?: boolean } = {}) {
  const params = useParams();
  const id = idOverride ?? params.id!;
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api.get<BookingView>(`/owner/bookings/${id}`) });
  const act = useBookingAction();
  const [confirm, setConfirm] = useState<null | 'cancel' | 'reject' | 'no-show'>(null);
  const [edit, setEdit] = useState(false);
  const [party, setParty] = useState(1);
  const [note, setNote] = useState('');
  const [paidOnsite, setPaidOnsite] = useState(0);
  const patch = useMutation({
    mutationFn: (b: BookingView) => api.patch<BookingView>(`/owner/bookings/${id}`, { expectedVersion: b.version, partySize: party !== b.partySize ? party : undefined, requestNote: note !== (b.requestNote ?? '') ? note : undefined, amountPaidOnsite: paidOnsite !== b.amounts.paidOnsite ? paidOnsite : undefined }),
    onSuccess: () => { setEdit(false); void qc.invalidateQueries({ queryKey: ['booking', id] }); void qc.invalidateQueries({ queryKey: ['bookings'] }); },
    onError: (e) => { if (errCode(e) === 'VERSION_CONFLICT') void qc.invalidateQueries({ queryKey: ['booking', id] }); },
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  const b = q.data;
  const departed = !!b.schedule && new Date(b.schedule.departAt) <= new Date();
  const returned = !!b.schedule && new Date(b.schedule.returnAt) <= new Date();
  const active = ['PENDING_APPROVAL', 'CONFIRMED', 'DEPARTURE_CONFIRMED'].includes(b.status);
  const startEdit = () => { setParty(b.partySize); setNote(b.requestNote ?? ''); setPaidOnsite(b.amounts.paidOnsite); setEdit(true); };
  const err = act.error ?? patch.error;

  return (
    <div className="space-y-4">
      {!embedded && <PageHeader title={`예약 ${b.bookingNo}`} back={() => nav(-1)} />}
      <div className="row"><BookingStatusBadge status={b.status} /><span className="text-sm text-neutral-600">{SOURCE_LABEL[b.source]} 예약 · {kstDateTime(b.createdAt)}</span></div>
      <div className="card space-y-1">
        <div className="text-xl font-bold">{b.guestName ?? '이름 없음'}</div>
        <a href={`tel:${b.guestPhone}`} className="text-lg text-brand-primary underline">{maskPhone(b.guestPhone)}</a>
        {b.schedule && <div className="text-base">{dateLabel(b.schedule.date)} {kstTime(b.schedule.departAt)} · {b.schedule.productName}</div>}
        <div className="text-base">{b.partySize}명 · {PAYMENT_METHOD_LABEL[b.paymentMethod]}</div>
        {b.requestNote && <p className="rounded-md bg-neutral-50 p-2 text-base">요청: {b.requestNote}</p>}
        {b.cancel && <p className="text-status-closing">취소 {kstDateTime(b.cancel.at)} · {b.cancel.note ?? b.cancel.reason}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="총액" value={won(b.amounts.total)} /><Stat label="온라인 결제" value={won(b.amounts.paid)} tone={b.amounts.paid > 0 ? 'ok' : undefined} />
        <Stat label="현장 수납" value={`${won(b.amounts.paidOnsite)} / ${won(b.amounts.onsite)}`} /><Stat label="환불" value={won(b.amounts.refunded)} tone={b.amounts.refunded ? 'warn' : undefined} />
      </div>
      {err && <p role="alert" className="text-status-closing">{errMsg(err)}</p>}
      {b.status === 'PENDING_APPROVAL' && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setConfirm('reject')}>거절</Button>
          <Button onClick={() => act.mutate({ id, action: 'approve' })} loading={act.isPending}>승인</Button>
        </div>
      )}
      {active && !edit && (
        <div className="grid grid-cols-2 gap-2">
          <Button size="md" variant="secondary" onClick={startEdit}>수정</Button>
          {b.status !== 'PENDING_APPROVAL' && <Button size="md" variant="secondary" onClick={() => setConfirm('cancel')}>업체 취소</Button>}
          {departed && b.status !== 'PENDING_APPROVAL' && <Button size="md" variant="secondary" onClick={() => setConfirm('no-show')}>노쇼</Button>}
          {returned && b.status !== 'PENDING_APPROVAL' && <Button size="md" variant="secondary" onClick={() => act.mutate({ id, action: 'complete' })}>이용 완료</Button>}
        </div>
      )}
      {edit && (
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); patch.mutate(b); }}>
          {b.amounts.paid === 0 ? <Stepper label="인원" value={party} max={50} onChange={setParty} /> : <p className="text-sm text-neutral-600">결제 완료 예약의 인원은 바꿀 수 없어요(취소 후 재예약).</p>}
          <Field label="현장 수납 금액"><input type="number" min={0} step={1000} value={paidOnsite} onChange={(e) => setPaidOnsite(Number(e.target.value))} /></Field>
          <Field label="요청사항"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-2"><Button type="button" size="md" variant="secondary" onClick={() => setEdit(false)}>취소</Button><Button type="submit" size="md" loading={patch.isPending}>저장</Button></div>
        </form>
      )}
      {!!b.passengers?.length && (
        <section className="card"><h2 className="mb-2 font-bold">동승자 {b.passengers.length}명</h2><ul className="space-y-1 text-base">{b.passengers.map((p) => <li key={p.id} className="row"><span>{p.name}{p.isLeader ? ' (대표)' : ''}</span><span className="text-sm text-neutral-600">{p.boardedAt ? `승선 ${kstTime(p.boardedAt)}` : ''}</span></li>)}</ul></section>
      )}
      {!!b.payments?.length && (
        <section className="card"><h2 className="mb-2 font-bold">결제·환불</h2>
          <ul className="space-y-1 text-sm">{b.payments.map((p) => <li key={p.id} className="row"><span>{p.orderId}</span><span>{won(p.amount)} · {p.status}</span></li>)}{b.refunds?.map((r) => <li key={r.id} className="row text-status-closing"><span>환불 {r.reason}</span><span>{won(r.amount)} · {r.status}</span></li>)}</ul>
        </section>
      )}
      {!!b.events?.length && (
        <section className="card"><h2 className="mb-2 font-bold">변경 이력</h2>
          <ol className="space-y-1 text-sm">{b.events.map((e, i) => <li key={i} className="row"><span>{e.from ? `${BOOKING_STATUS_LABEL[e.from] ?? e.from} → ` : ''}{BOOKING_STATUS_LABEL[e.to] ?? e.to}{e.reason ? ` · ${e.reason}` : ''}</span><span className="text-neutral-600">{kstDateTime(e.at)} · {e.actorType}</span></li>)}</ol>
        </section>
      )}
      <ConfirmDialog open={confirm === 'cancel'} title="업체 사정으로 취소할까요?" body={`결제된 ${won(b.amounts.paid - b.amounts.refunded)}이 전액 환불되고 고객에게 알림이 갑니다. 되돌릴 수 없어요.`} confirmLabel="취소하고 전액 환불" danger loading={act.isPending} onClose={() => setConfirm(null)} onConfirm={() => act.mutate({ id, action: 'cancel', body: {} }, { onSuccess: () => setConfirm(null) })} />
      <ConfirmDialog open={confirm === 'reject'} title="예약을 거절할까요?" body="결제된 금액은 전액 환불됩니다." confirmLabel="거절" danger loading={act.isPending} onClose={() => setConfirm(null)} onConfirm={() => act.mutate({ id, action: 'reject', body: { reasonCode: 'FULL' } }, { onSuccess: () => setConfirm(null) })} />
      <ConfirmDialog open={confirm === 'no-show'} title="노쇼로 처리할까요?" body="고객이 출항 시각에 오지 않은 경우에만 처리해 주세요. 환불은 발생하지 않습니다." confirmLabel="노쇼 처리" danger loading={act.isPending} onClose={() => setConfirm(null)} onConfirm={() => act.mutate({ id, action: 'no-show' }, { onSuccess: () => setConfirm(null) })} />
    </div>
  );
}
