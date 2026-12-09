import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@multtae/ui';
import { newIdempotencyKey } from '@multtae/api-client';
import { api } from '../lib/api';
import type { BookingView, CalendarItem } from '../lib/types';
import { addMonths, dateLabel, formatPhone, kstDateTime, kstTime, won, ymKst } from '../lib/format';
import { errCode, errDetails, errMsg } from '../lib/errors';
import { Field, Loading, PageHeader, Segmented, Stepper } from '../components/ui';

type Pay = 'ONSITE' | 'TRANSFER' | 'LINK';

export default function QuickBookingPage() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const ym = ymKst();
  const cal = useQuery({ queryKey: ['calendar-2m', ym], queryFn: async () => (await Promise.all([api.get<CalendarItem[]>(`/owner/calendar?month=${ym}`), api.get<CalendarItem[]>(`/owner/calendar?month=${addMonths(ym, 1)}`)])).flat() });
  const open = useMemo(() => (cal.data ?? []).filter((s) => ['OPEN', 'CLOSED'].includes(s.status) && new Date(s.departAt) > new Date()).sort((a, b) => a.departAt.localeCompare(b.departAt)), [cal.data]);
  const [scheduleId, setScheduleId] = useState(sp.get('scheduleId') ?? '');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [party, setParty] = useState(2);
  const [pay, setPay] = useState<Pay>('ONSITE');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [done, setDone] = useState<(BookingView & { paymentLink: { expiresAt: string } | null }) | null>(null);
  const sched = open.find((s) => s.id === scheduleId) ?? (!scheduleId ? open[0] : undefined);
  const effectiveId = sched?.id ?? '';

  const m = useMutation({
    mutationFn: () => api.post<BookingView & { paymentLink: { expiresAt: string } | null }>('/owner/bookings/quick', { scheduleId: effectiveId, guestName: name.trim(), guestPhone: phone, partySize: party, paymentMethod: pay, requestNote: note || undefined }, { idempotencyKey: key }),
    onSuccess: (b) => { setDone(b); void cal.refetch(); },
  });
  const conflictRemaining = errCode(m.error) === 'SEAT_CONFLICT' ? errDetails<{ remaining: number }>(m.error)?.remaining : undefined;
  const reset = () => { setDone(null); setName(''); setPhone(''); setParty(2); setNote(''); setKey(newIdempotencyKey()); m.reset(); };

  if (done) {
    return (
      <div className="space-y-4">
        <PageHeader title="저장했어요" />
        <div className="card space-y-2 text-lg">
          <div className="text-2xl font-extrabold">{done.bookingNo}</div>
          <div>{done.guestName} · {done.partySize}명</div>
          {done.schedule && <div>{dateLabel(done.schedule.date)} {kstTime(done.schedule.departAt)} {done.schedule.productName}</div>}
          <div>총 {won(done.amounts.total)}{done.paymentMethod === 'LINK' ? ` · 예약금 ${won(done.amounts.deposit)}` : ' · 현장/입금'}</div>
          {done.paymentLink && <p className="rounded-md bg-status-available-bg p-3 text-base text-status-available">결제 링크를 문자로 보냈어요 · {kstDateTime(done.paymentLink.expiresAt)}까지</p>}
        </div>
        <Button onClick={reset}>다음 예약</Button>
        <Button variant="secondary" onClick={() => nav(`/bookings/${done.id}`)}>예약 상세</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="전화 예약 기록" back={() => nav(-1)} />
      {cal.isPending ? <Loading rows={2} /> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <Field label="일정">
            <select value={effectiveId} onChange={(e) => setScheduleId(e.target.value)} required className="text-lg">
              {open.length === 0 && <option value="">열린 일정이 없어요</option>}
              {open.map((s) => <option key={s.id} value={s.id}>{dateLabel(s.date)} {kstTime(s.departAt)} {s.productName} · {s.remaining}자리</option>)}
            </select>
          </Field>
          <Field label="이름"><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="off" className="text-xl" /></Field>
          <Field label="전화번호"><input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} required className="text-xl" /></Field>
          <div className="card"><Stepper label="인원" value={party} max={Math.max(1, sched?.remaining ?? 50)} onChange={setParty} />{sched && <p className="mt-1 text-sm text-neutral-600">잔여 {sched.remaining}자리 · 1인 {won(sched.pricePerPerson)} · 총 {won(sched.pricePerPerson * party)}</p>}</div>
          <Field label="결제"><Segmented<Pay> value={pay} onChange={setPay} options={[{ value: 'ONSITE', label: '현장 결제' }, { value: 'TRANSFER', label: '계좌 입금' }, { value: 'LINK', label: '결제 링크' }]} /></Field>
          <Field label="메모(선택)"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="초보 2명, 장비 대여" /></Field>
          {m.isError && (
            <div role="alert" className="rounded-md bg-status-closing-bg p-3 text-status-closing">
              {errMsg(m.error)}
              {conflictRemaining !== undefined && conflictRemaining > 0 && <Button type="button" size="md" variant="secondary" className="mt-2" onClick={() => { setParty(conflictRemaining); setKey(newIdempotencyKey()); m.reset(); }}>{conflictRemaining}명으로 변경</Button>}
            </div>
          )}
          <Button type="submit" loading={m.isPending} disabled={!effectiveId || !name.trim() || phone.replace(/\D/g, '').length < 10}>예약 저장</Button>
        </form>
      )}
    </div>
  );
}
