import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, BookingStatusBadge } from '@multtae/ui';
import { newIdempotencyKey } from '@multtae/api-client';
import { api } from '../lib/api';
import type { Manifest } from '../lib/types';
import { dateLabel, kstTime, maskPhone, PAYMENT_METHOD_LABEL, won } from '../lib/format';
import { errCode, errMsg } from '../lib/errors';
import { Loading, PageHeader, QueryError } from '../components/ui';

export default function ManifestPage() {
  const { scheduleId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['manifest', scheduleId], queryFn: () => api.get<Manifest>(`/owner/schedules/${scheduleId}/manifest`), refetchInterval: 30_000 });
  const check = useMutation({
    mutationFn: (p: { passengerId: string; expectedVersion: number; boarded: boolean }) => api.patch(`/owner/schedules/${scheduleId}/manifest/check`, { operationId: newIdempotencyKey(), ...p }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['manifest', scheduleId] }),
  });
  if (q.isPending) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  const m = q.data;
  const checkable = !['CANCELLED_WEATHER', 'CANCELLED_BUSINESS', 'DONE'].includes(m.schedule.status);
  return (
    <div className="space-y-4">
      <PageHeader title="승선 명부" back={() => nav(-1)} right={<Button size="md" variant="secondary" className="!w-auto no-print" onClick={() => window.print()}>인쇄</Button>} />
      <div className="card"><div className="text-xl font-bold">{dateLabel(m.schedule.date)} {kstTime(m.schedule.departAt)} {m.schedule.productName}</div><div className="text-lg">승선 {m.boarded} / {m.totalPassengers}명 (정원 {m.schedule.capacity})</div></div>
      {check.isError && <p role="alert" className="rounded-md bg-status-closing-bg p-3 text-status-closing">{errCode(check.error) === 'VERSION_CONFLICT' ? '다른 기기에서 먼저 체크되었어요. 최신 상태로 갱신했어요.' : errMsg(check.error)}</p>}
      {m.bookings.length === 0 ? <EmptyState reason="이 일정에는 승선할 예약이 없어요" /> : m.bookings.map((b) => (
        <section key={b.id} className="card">
          <div className="row"><div><strong className="text-lg">{b.guestName ?? '이름 없음'}</strong> <span className="text-sm text-neutral-600">{maskPhone(b.guestPhone)} · {b.bookingNo}</span></div><BookingStatusBadge status={b.status} /></div>
          <div className="mt-1 text-sm text-neutral-600">{b.partySize}명 · {PAYMENT_METHOD_LABEL[b.paymentMethod]} · 결제 {won(b.amountPaid)}{b.amountOnsite ? ` · 현장 ${won(b.amountPaidOnsite)}/${won(b.amountOnsite)}` : ''}{b.requestNote ? ` · ${b.requestNote}` : ''}</div>
          <ul className="mt-2 divide-y divide-neutral-100">{b.passengers.map((p) => (
            <li key={p.id} className="row py-2">
              <span className="text-lg">{p.name}{p.isLeader ? ' (대표)' : ''}</span>
              <button type="button" disabled={!checkable || check.isPending} aria-pressed={!!p.boardedAt} onClick={() => check.mutate({ passengerId: p.id, expectedVersion: p.version, boarded: !p.boardedAt })}
                className={`no-print min-h-touch min-w-28 rounded-md px-3 text-base font-bold ${p.boardedAt ? 'bg-status-available text-white' : 'bg-neutral-100 text-neutral-900'} disabled:opacity-50`}>{p.boardedAt ? `승선 ${kstTime(p.boardedAt)}` : '승선 체크'}</button>
              <span className="hidden print:inline">{p.boardedAt ? '☑' : '☐'}</span>
            </li>
          ))}</ul>
        </section>
      ))}
    </div>
  );
}
