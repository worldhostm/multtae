'use client';
import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, RemainingBadge, EmptyState, type DisplayState } from '@multtae/ui';
import { newIdempotencyKey, type BookingView } from '@multtae/api-client';
import { api, authFor, session } from '../../../../lib/api';
import { addMonths, dateLabel, kstTime, won, ymKst } from '../../../../lib/format';
import { errCode, errDetails, errMsg } from '../../../../lib/errors';
import { useScheduleRealtime } from '../../../../lib/socket';
import { useAuth } from '../../../providers';
import { Loading, PageHeader, PhoneOtpForm, QueryError, Sheet, Stepper } from '../../../components/ui';
import { ConflictDialog } from '../../../components/conflict-dialog';

interface Sched { id: string; productId: string; date: string; departAt: string; returnAt: string; capacity: number; remaining: number; pricePerPerson: number; status: string; sellable: boolean; display: DisplayState; version: number }

export default function BookPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [month, setMonth] = useState(ymKst());
  const [sel, setSel] = useState<Sched | null>(null);
  const [party, setParty] = useState(1);
  const [needOtp, setNeedOtp] = useState(false);
  const [conflict, setConflict] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const q = useQuery({ queryKey: ['availability', slug, month], queryFn: () => api.get<{ schedules: Sched[] }>(`/public/businesses/${slug}/availability?month=${month}`), refetchInterval: 30_000 });
  useScheduleRealtime(sel?.id ?? null, (d) => { setSel((s) => (s && s.id === d.scheduleId ? { ...s, remaining: d.remaining } : s)); void qc.invalidateQueries({ queryKey: ['availability', slug] }); });
  const byDate = useMemo(() => { const m = new Map<string, Sched[]>(); for (const s of q.data?.schedules ?? []) m.set(s.date, [...(m.get(s.date) ?? []), s]); return [...m.entries()]; }, [q.data]);

  const hold = async (scheduleId: string, size: number) => {
    setHolding(true); setError(null);
    try {
      const b = await api.post<BookingView>('/bookings/hold', { scheduleId, partySize: size }, { idempotencyKey: newIdempotencyKey(), ...authFor() });
      if (b.bookingToken) session.setBookingToken(b.id, b.bookingToken);
      router.push(`/book/${b.id}/details`);
    } catch (e) {
      const code = errCode(e);
      if (code === 'SEAT_CONFLICT') { setConflict(errDetails<{ remaining: number }>(e)?.remaining ?? 0); void qc.invalidateQueries({ queryKey: ['availability', slug] }); }
      else if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN' || (e as { status?: number }).status === 401) { session.setGuest(null); setNeedOtp(true); }
      else setError(errMsg(e));
    } finally { setHolding(false); }
  };
  const start = () => { if (!sel) return; if (user || session.getGuest()) void hold(sel.id, party); else setNeedOtp(true); };

  return (
    <main className="container pb-10">
      <PageHeader title="날짜 선택" back={`/s/${slug}`} />
      <div className="row mb-4"><Button size="md" variant="secondary" className="!w-auto" onClick={() => setMonth(addMonths(month, -1))} aria-label="이전 달">‹</Button><strong className="text-lg">{month.replace('-', '년 ')}월</strong><Button size="md" variant="secondary" className="!w-auto" onClick={() => setMonth(addMonths(month, 1))} aria-label="다음 달">›</Button></div>
      {q.isPending ? <Loading rows={5} /> : q.isError ? <QueryError error={q.error} retry={q.refetch} /> : byDate.length === 0 ? <EmptyState reason="이 달에는 출조 일정이 없어요" action={<Button size="md" className="!w-auto" onClick={() => setMonth(addMonths(month, 1))}>다음 달 보기</Button>} /> : (
        <ul className="space-y-3">
          {byDate.map(([date, list]) => (
            <li key={date}>
              <h2 className="mb-1 text-base font-bold">{dateLabel(date)}</h2>
              <ul className="space-y-2">{list.map((s) => (
                <li key={s.id}>
                  <button type="button" disabled={!s.sellable} onClick={() => { setSel(s); setParty(1); }} className="card row w-full text-left disabled:opacity-60" aria-label={`${kstTime(s.departAt)} 출항, ${s.remaining}자리, ${won(s.pricePerPerson)}`}>
                    <div><div className="text-lg font-bold">{kstTime(s.departAt)} 출항</div><div className="text-sm text-neutral-600">~{kstTime(s.returnAt)} · {won(s.pricePerPerson)}/1인</div></div>
                    <RemainingBadge remaining={s.remaining} display={s.display} />
                  </button>
                </li>
              ))}</ul>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={!!sel && !needOtp} title={sel ? `${dateLabel(sel.date)} ${kstTime(sel.departAt)} 출항` : ''} onClose={() => setSel(null)}>
        {sel && (
          <div className="space-y-4">
            <div className="row text-sm text-neutral-600"><span>1인 {won(sel.pricePerPerson)}</span><RemainingBadge remaining={sel.remaining} display={sel.display} /></div>
            <Stepper label="인원" value={party} max={Math.max(1, Math.min(sel.remaining, 50))} onChange={setParty} />
            <p className="text-xs text-neutral-600">자리를 잡으면 10분 동안 확보돼요. 그 안에 정보 입력과 결제를 마쳐 주세요.</p>
            {error && <p role="alert" className="text-status-closing">{error}</p>}
            <Button loading={holding} disabled={sel.remaining === 0} onClick={start}>{party}명 · {won(sel.pricePerPerson * party)} 자리 잡기</Button>
          </div>
        )}
      </Sheet>
      <Sheet open={needOtp} title="휴대폰 인증" onClose={() => setNeedOtp(false)}>
        <p className="mb-3 text-sm text-neutral-600">예약 확인·안내 문자를 받을 번호예요. 회원 가입 없이 진행돼요.</p>
        <PhoneOtpForm purpose="GUEST_BOOKING" submitLabel="인증하고 자리 잡기" onVerified={async (r) => { session.setGuest(r.guestToken as string); setNeedOtp(false); if (sel) await hold(sel.id, party); }} />
      </Sheet>
      <ConflictDialog remaining={conflict} onClose={() => { setConflict(null); setSel(null); }} onRetry={(n) => { setConflict(null); setParty(n); if (sel) void hold(sel.id, n); }} />
    </main>
  );
}
