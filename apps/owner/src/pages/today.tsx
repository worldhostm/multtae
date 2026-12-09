import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState, SCHEDULE_STATUS_LABEL } from '@multtae/ui';
import { api } from '../lib/api';
import type { TodayView } from '../lib/types';
import { dateLabel, kstTime } from '../lib/format';
import { useBookingAction } from '../lib/actions';
import { BookingCard } from '../components/booking-card';
import { ConfirmDialog, Loading, PageHeader, QueryError } from '../components/ui';
import { errMsg } from '../lib/errors';

export default function TodayPage() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['today'], queryFn: () => api.get<TodayView>('/owner/today'), refetchInterval: 60_000 });
  const act = useBookingAction();
  const [reject, setReject] = useState<{ id: string; reason: 'FULL' | 'WEATHER_RISK' | 'OTHER' } | null>(null);

  if (q.isPending) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  const d = q.data;
  const todoLink = (t: TodayView['todos'][number]) => t.kind === 'APPROVALS' ? '/bookings?status=PENDING_APPROVAL' : t.kind === 'DECISION' ? `/departure/${t.scheduleId}` : '/bookings?paymentMethod=LINK';

  return (
    <div className="space-y-6">
      <PageHeader title={`오늘 · ${dateLabel(d.date)}`} />
      <section aria-labelledby="todo">
        <h2 id="todo" className="mb-2 text-base font-bold text-neutral-600">할 일</h2>
        {d.todos.length === 0 ? <EmptyState reason="오늘 처리할 일이 없어요" /> : (
          <div className="grid gap-2 md:grid-cols-2">
            {d.todos.map((t, i) => <Link key={i} to={todoLink(t)} className="card row border-l-4 border-status-few-left"><span className="text-lg font-bold">{t.title}</span><span aria-hidden>›</span></Link>)}
          </div>
        )}
      </section>
      <section aria-labelledby="sched">
        <h2 id="sched" className="mb-2 text-base font-bold text-neutral-600">오늘·내일 출조</h2>
        {d.schedules.length === 0 ? <EmptyState reason="오늘·내일 출조 일정이 없어요" action={<Link to="/calendar" className="font-semibold text-brand-primary underline">달력에서 일정 열기</Link>} /> : (
          <div className="grid gap-2 md:grid-cols-2">
            {d.schedules.map((s) => (
              <article key={s.id} className="card">
                <div className="row"><strong className="text-lg">{dateLabel(s.date)} {kstTime(s.departAt)} {s.productName}</strong><span className="text-sm">{SCHEDULE_STATUS_LABEL[s.status] ?? s.status}</span></div>
                <div className="mt-1 text-base">{s.reserved}/{s.capacity}명{s.pendingApproval ? ` · 승인 대기 ${s.pendingApproval}` : ''}{s.processingPayments ? ` · 결제 확인 중 ${s.processingPayments}` : ''}</div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button size="md" variant="secondary" onClick={() => nav(`/manifest/${s.id}`)}>명부</Button>
                  <Button size="md" onClick={() => nav(`/departure/${s.id}`)} disabled={!['OPEN', 'CLOSED'].includes(s.status)}>출항 결정</Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <section aria-labelledby="pa">
        <h2 id="pa" className="mb-2 text-base font-bold text-neutral-600">승인 대기 {d.pendingApprovals.length}건</h2>
        {act.isError && <p role="alert" className="mb-2 text-status-closing">{errMsg(act.error)}</p>}
        <div className="grid gap-2 md:grid-cols-2">
          {d.pendingApprovals.map((b) => (
            <BookingCard key={b.id} b={b} actions={<>
              <Button size="md" variant="secondary" onClick={() => setReject({ id: b.id, reason: 'FULL' })} disabled={act.isPending}>거절</Button>
              <Button size="md" onClick={() => act.mutate({ id: b.id, action: 'approve' })} loading={act.isPending && act.variables?.id === b.id}>승인</Button>
            </>} />
          ))}
        </div>
      </section>
      <ConfirmDialog open={!!reject} title="예약을 거절할까요?" confirmLabel="거절하고 전액 환불" danger loading={act.isPending} onClose={() => setReject(null)}
        onConfirm={() => reject && act.mutate({ id: reject.id, action: 'reject', body: { reasonCode: reject.reason } }, { onSuccess: () => setReject(null) })}
        body={reject && (
          <div className="space-y-2">
            <p>결제된 금액은 전액 환불되고 고객에게 알림이 갑니다.</p>
            <select value={reject.reason} onChange={(e) => setReject({ ...reject, reason: e.target.value as any })} aria-label="거절 사유">
              <option value="FULL">정원 마감</option><option value="WEATHER_RISK">기상 우려</option><option value="OTHER">기타</option>
            </select>
          </div>
        )} />
    </div>
  );
}
