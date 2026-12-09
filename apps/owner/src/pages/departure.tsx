import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, BookingStatusBadge, SCHEDULE_STATUS_LABEL } from '@multtae/ui';
import { newIdempotencyKey } from '@multtae/api-client';
import { api } from '../lib/api';
import type { DecisionPreview, DecisionResult } from '../lib/types';
import { dateLabel, kstTime, won } from '../lib/format';
import { errCode, errDetails, errMsg } from '../lib/errors';
import { ConfirmDialog, Loading, PageHeader, QueryError, Stat } from '../components/ui';

type Decision = 'DEPART' | 'CANCEL_WEATHER' | 'CANCEL_BUSINESS';
const REFUND_LABEL: Record<string, string> = { DONE: '환불 완료', PENDING: '환불 진행 중', FAILED: '환불 실패 · 확인 필요', NEEDS_REVIEW: '환불 미등록 · 확인 필요', NONE: '환불 대상 아님' };
const NOTI_LABEL: Record<string, string> = { DELIVERED: '전달됨', ACCEPTED: '접수됨', QUEUED: '대기', FAILED: '실패', NOT_REQUIRED: '해당 없음' };

export default function DeparturePage() {
  const { scheduleId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const preview = useQuery({ queryKey: ['decision-preview', scheduleId], queryFn: () => api.get<DecisionPreview>(`/owner/schedules/${scheduleId}/decision-preview`) });
  const [confirm, setConfirm] = useState<Decision | null>(null);
  const [note, setNote] = useState('');
  const [operationId, setOperationId] = useState<string | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  const exec = useMutation({
    mutationFn: (d: Decision) => api.post<{ operationId: string }>(`/owner/schedules/${scheduleId}/decision`, { decision: d, expectedVersion: preview.data!.scheduleVersion, note: note || undefined }, { idempotencyKey: key }),
    onSuccess: (r) => { setOperationId(r.operationId); setConfirm(null); void qc.invalidateQueries({ queryKey: ['calendar'] }); void qc.invalidateQueries({ queryKey: ['today'] }); },
    onError: (e) => { if (errCode(e) === 'SCHEDULE_VERSION_CONFLICT') { const p = errDetails<{ preview: DecisionPreview }>(e)?.preview; if (p) qc.setQueryData(['decision-preview', scheduleId], p); setKey(newIdempotencyKey()); setConfirm(null); } },
  });
  const result = useQuery({
    queryKey: ['decision-result', scheduleId, operationId], enabled: !!operationId,
    queryFn: () => api.get<DecisionResult>(`/owner/schedules/${scheduleId}/decision-result?operationId=${operationId}`),
    refetchInterval: (q) => (q.state.data?.complete || (q.state.dataUpdateCount > 40) ? false : 3000),
  });
  useEffect(() => { if (!operationId) void preview.refetch(); }, [operationId, preview]);

  if (preview.isPending) return <Loading />;
  if (preview.isError) return <QueryError error={preview.error} retry={preview.refetch} />;
  const p = preview.data;
  const terminal = ['DEPARTURE_CONFIRMED', 'CANCELLED_WEATHER', 'CANCELLED_BUSINESS', 'DONE'].includes(p.schedule.status);

  if (operationId) {
    const r = result.data;
    return (
      <div className="space-y-4">
        <PageHeader title="처리 결과" back={() => nav('/today')} />
        {!r ? <Loading /> : (<>
          <div className={`card text-lg font-bold ${r.allRefundsDone ? 'text-status-available' : 'text-status-few-left'}`}>
            {r.decision === 'DEPART' ? '출항 확정 처리됨' : r.allRefundsDone ? '전원 환불 완료' : `환불 진행 중 ${r.bookings.filter((b) => b.refund.status === 'PENDING').length}건 · 확인 필요 ${r.bookings.filter((b) => ['FAILED', 'NEEDS_REVIEW'].includes(b.refund.status)).length}건`}
            <div className="text-sm font-normal text-neutral-600">알림 {r.allNotified ? '전원 전달·접수' : '일부 대기/실패'}{!r.complete && ' · 자동 갱신 중'}</div>
          </div>
          <ul className="space-y-2">{r.bookings.map((b) => (
            <li key={b.bookingId} className="card text-base">
              <div className="row"><strong>{b.guestName ?? '이름 없음'} · {b.partySize}명</strong><BookingStatusBadge status={b.status} /></div>
              <div className="mt-1 text-sm text-neutral-600">{b.bookingNo} · 결제 {won(b.amountPaid)} · 환불 {won(b.amountRefunded)}</div>
              <div className="mt-1 grid grid-cols-2 gap-2 text-sm"><span className={b.refund.status === 'DONE' || b.refund.status === 'NONE' ? 'text-status-available' : 'text-status-few-left'}>{REFUND_LABEL[b.refund.status] ?? b.refund.status}</span><span className={b.notification.status === 'FAILED' ? 'text-status-closing' : ''}>알림: {NOTI_LABEL[b.notification.status] ?? b.notification.status}</span></div>
            </li>
          ))}</ul>
        </>)}
        <Button variant="secondary" onClick={() => nav('/today')}>오늘 화면으로</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="출항 결정" back={() => nav(-1)} />
      <div className="card"><div className="text-xl font-bold">{dateLabel(p.schedule.date)} {kstTime(p.schedule.departAt)} {p.schedule.productName}</div><div className="text-sm text-neutral-600">{SCHEDULE_STATUS_LABEL[p.schedule.status] ?? p.schedule.status} · {p.note}</div></div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="예약" value={`${p.totalBookings}건 ${p.totalPassengers}명`} /><Stat label="확정" value={`${p.confirmed}건 ${p.confirmedPassengers}명`} tone="ok" />
        <Stat label="승인 대기·결제 확인" value={`${p.pendingApproval} · ${p.processingPayments}`} tone={p.pendingApproval + p.processingPayments ? 'warn' : undefined} /><Stat label="취소 시 환불 예정" value={won(p.refundTotal)} />
      </div>
      {p.blockers.length > 0 && (
        <div className="rounded-md bg-status-few-left-bg p-3 text-status-few-left">
          <strong>출항 확정 전 처리할 예약이 있어요</strong>
          <ul className="mt-1 text-sm">{p.bookings.filter((b) => ['PENDING_APPROVAL', 'PAYMENT_PROCESSING'].includes(b.status)).map((b) => <li key={b.id}><button type="button" className="underline" onClick={() => nav(`/bookings/${b.id}`)}>{b.bookingNo} {b.guestName} · {b.status === 'PENDING_APPROVAL' ? '승인 대기' : '결제 확인 중'}</button></li>)}</ul>
        </div>
      )}
      {exec.isError && <p role="alert" className="rounded-md bg-status-closing-bg p-3 text-status-closing">{errMsg(exec.error)}</p>}
      {terminal ? <p className="card text-center text-lg">이미 {SCHEDULE_STATUS_LABEL[p.schedule.status]} 처리된 일정이에요.</p> : (
        <div className="space-y-2">
          <Button onClick={() => setConfirm('DEPART')} disabled={!p.canDepart}>출항 확정</Button>
          <Button variant="danger" onClick={() => setConfirm('CANCEL_WEATHER')}>기상 취소</Button>
          <Button variant="secondary" size="md" onClick={() => setConfirm('CANCEL_BUSINESS')}>업체 사정 취소</Button>
        </div>
      )}
      {p.alternatives.length > 0 && <div className="card text-sm text-neutral-600">대체 일정 안내용: {p.alternatives.map((a) => `${dateLabel(a.date)} ${kstTime(a.departAt)}`).join(' · ')} (고객은 환불 후 새로 예약)</div>}
      <section className="card"><h2 className="mb-2 font-bold">영향 받는 예약 {p.bookings.length}건</h2><ul className="space-y-1 text-sm">{p.bookings.map((b) => <li key={b.id} className="row"><span>{b.guestName ?? '이름 없음'} {b.partySize}명 · {b.bookingNo}</span><span><BookingStatusBadge status={b.status} /> {b.refundExpected ? won(b.refundExpected) : ''}</span></li>)}</ul></section>
      <ConfirmDialog open={!!confirm} loading={exec.isPending} danger={confirm !== 'DEPART'} onClose={() => setConfirm(null)} onConfirm={() => confirm && exec.mutate(confirm)}
        title={confirm === 'DEPART' ? '출항을 확정할까요?' : confirm === 'CANCEL_WEATHER' ? '기상 악화로 취소할까요?' : '업체 사정으로 취소할까요?'}
        confirmLabel={confirm === 'DEPART' ? '출항 확정' : confirm === 'CANCEL_WEATHER' ? '기상 취소' : '업체 취소'}
        body={<div className="space-y-2">
          <p>{confirm === 'DEPART' ? `${p.confirmedPassengers}명에게 출항 확정 알림이 가고 신규 예약은 닫힙니다.` : `${p.totalBookings}건 ${p.totalPassengers}명에게 알림이 가고 ${won(p.refundTotal)}이 환불됩니다. 되돌릴 수 없어요.`}</p>
          <input placeholder="메모(선택) 예: 풍랑주의보" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </div>} />
    </div>
  );
}
