import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, RemainingBadge, SCHEDULE_STATUS_LABEL, type DisplayState } from '@multtae/ui';
import { api } from '../lib/api';
import type { CalendarItem, Product } from '../lib/types';
import { addMonths, kstTime, WEEKDAYS, won, ymKst, ymdKst } from '../lib/format';
import { useCan } from '../context/auth';
import { errMsg } from '../lib/errors';
import { Field, Loading, PageHeader, QueryError, Sheet } from '../components/ui';

function display(s: CalendarItem): DisplayState {
  if (s.status === 'CANCELLED_WEATHER') return 'weather-cancel';
  if (s.status === 'CANCELLED_BUSINESS') return 'closed';
  if (s.status === 'SUSPENDED') return 'suspended';
  if (s.status === 'DEPARTURE_CONFIRMED') return 'departure-ok';
  if (s.status === 'DONE' || s.status === 'CLOSED' || s.remaining === 0 || new Date(s.bookingClosesAt) <= new Date()) return 'closed';
  return s.remaining <= Math.max(2, Math.ceil(s.capacity * 0.2)) ? 'few-left' : 'available';
}

const ACTIONS = [{ v: 'CLOSE', l: '마감' }, { v: 'OPEN', l: '열기(없으면 생성)' }, { v: 'SUSPEND', l: '휴항' }, { v: 'SET_CAPACITY', l: '정원 변경' }, { v: 'SET_PRICE', l: '가격 변경' }] as const;

export default function CalendarPage() {
  const [ym, setYm] = useState(ymKst());
  const nav = useNavigate();
  const qc = useQueryClient();
  const manager = useCan('MANAGER');
  const q = useQuery({ queryKey: ['calendar', ym], queryFn: () => api.get<CalendarItem[]>(`/owner/calendar?month=${ym}`) });
  const products = useQuery({ queryKey: ['products'], queryFn: () => api.get<Product[]>('/owner/products'), enabled: manager });
  const [day, setDay] = useState<string | null>(null);
  const [multi, setMulti] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ productId: string; action: (typeof ACTIONS)[number]['v']; capacity: number; price: number } | null>(null);
  const [results, setResults] = useState<{ date: string; ok: boolean; reason?: string; affectedBookings?: number }[] | null>(null);
  const bulkMut = useMutation({
    mutationFn: () => api.post<{ results: typeof results }>('/owner/schedules/bulk', { productId: bulk!.productId, dates: [...picked].sort(), action: bulk!.action, capacity: bulk!.action === 'SET_CAPACITY' ? bulk!.capacity : undefined, pricePerPerson: bulk!.action === 'SET_PRICE' ? bulk!.price : undefined }),
    onSuccess: (r) => { setResults(r.results); setPicked(new Set()); setMulti(false); void qc.invalidateQueries({ queryKey: ['calendar'] }); },
  });

  const byDate = useMemo(() => { const m = new Map<string, CalendarItem[]>(); for (const s of q.data ?? []) m.set(s.date, [...(m.get(s.date) ?? []), s]); return m; }, [q.data]);
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // 월요일 시작
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)] as (string | null)[];
  const today = ymdKst();

  return (
    <div>
      <PageHeader title="달력" right={manager ? <Button size="md" variant={multi ? 'primary' : 'secondary'} className="!w-auto" onClick={() => { setMulti(!multi); setPicked(new Set()); }}>{multi ? `선택 ${picked.size}일` : '여러 날 선택'}</Button> : undefined} />
      <div className="row mb-3">
        <button type="button" aria-label="이전 달" className="min-h-touch min-w-touch rounded-md bg-white text-xl" onClick={() => setYm(addMonths(ym, -1))}>‹</button>
        <strong className="text-lg">{y}년 {m}월</strong>
        <button type="button" aria-label="다음 달" className="min-h-touch min-w-touch rounded-md bg-white text-xl" onClick={() => setYm(addMonths(ym, 1))}>›</button>
      </div>
      {q.isPending ? <Loading /> : q.isError ? <QueryError error={q.error} retry={q.refetch} /> : (
        <div className="grid grid-cols-7 gap-1">
          {['월', '화', '수', '목', '금', '토', '일'].map((w) => <div key={w} className="py-1 text-center text-xs font-bold text-neutral-600">{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={`e${i}`} />;
            const list = byDate.get(d) ?? [];
            const sel = picked.has(d);
            return (
              <button key={d} type="button" aria-label={`${d} 일정 ${list.length}건`} aria-pressed={multi ? sel : undefined} onClick={() => { if (multi) { const n = new Set(picked); if (sel) n.delete(d); else n.add(d); setPicked(n); } else setDay(d); }}
                className={`flex min-h-20 flex-col gap-0.5 rounded-md border p-1 text-left ${sel ? 'border-brand-primary bg-brand-primary/10' : 'border-neutral-100 bg-white'} ${d === today ? 'ring-2 ring-brand-primary' : ''}`}>
                <span className={`text-sm font-bold ${d < today ? 'text-neutral-400' : ''}`}>{Number(d.slice(8))}</span>
                {list.slice(0, 2).map((s) => <span key={s.id} className={`truncate rounded px-1 text-[11px] font-semibold ${display(s) === 'available' ? 'bg-status-available-bg text-status-available' : display(s) === 'few-left' ? 'bg-status-few-left-bg text-status-few-left' : display(s) === 'weather-cancel' ? 'bg-status-closing-bg text-status-weather-cancel' : display(s) === 'departure-ok' ? 'bg-status-available-bg text-status-departure-ok' : 'bg-status-closed-bg text-status-closed'}`}>{kstTime(s.departAt)} {s.reserved}/{s.capacity}</span>)}
                {list.length > 2 && <span className="text-[11px] text-neutral-600">+{list.length - 2}</span>}
              </button>
            );
          })}
        </div>
      )}
      {multi && picked.size > 0 && manager && (
        <div className="card mt-4 space-y-3">
          <h2 className="font-bold">선택한 {picked.size}일 일괄 변경</h2>
          <Field label="상품"><select value={bulk?.productId ?? ''} onChange={(e) => setBulk({ productId: e.target.value, action: 'CLOSE', capacity: 10, price: 0 })}><option value="">상품 선택</option>{products.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.departTime})</option>)}</select></Field>
          {bulk && (<>
            <div className="flex flex-wrap gap-2">{ACTIONS.map((a) => <button key={a.v} type="button" className="chip" aria-pressed={bulk.action === a.v} onClick={() => setBulk({ ...bulk, action: a.v })}>{a.l}</button>)}</div>
            {bulk.action === 'SET_CAPACITY' && <Field label="정원"><input type="number" min={1} value={bulk.capacity} onChange={(e) => setBulk({ ...bulk, capacity: Number(e.target.value) })} /></Field>}
            {bulk.action === 'SET_PRICE' && <Field label="1인 가격(원)"><input type="number" min={0} step={1000} value={bulk.price} onChange={(e) => setBulk({ ...bulk, price: Number(e.target.value) })} /></Field>}
            {bulkMut.isError && <p role="alert" className="text-status-closing">{errMsg(bulkMut.error)}</p>}
            <Button onClick={() => bulkMut.mutate()} loading={bulkMut.isPending} disabled={!bulk.productId}>적용</Button>
          </>)}
        </div>
      )}
      {results && (
        <div className="card mt-4">
          <div className="row"><h2 className="font-bold">일괄 변경 결과</h2><button type="button" className="text-sm underline" onClick={() => setResults(null)}>닫기</button></div>
          <ul className="mt-2 space-y-1 text-sm">{results.map((r) => <li key={r.date} className="row"><span>{r.date}</span><span className={r.ok ? 'text-status-available' : 'text-status-closing'}>{r.ok ? `완료${r.affectedBookings ? ` · 예약 ${r.affectedBookings}건` : ''}` : r.reason === 'HAS_ACTIVE_BOOKINGS_USE_DECISION' ? '예약이 있어 출항 결정 화면에서 처리' : r.reason === 'CAPACITY_BELOW_RESERVED' ? `정원이 점유(${r.affectedBookings}명)보다 작아요` : r.reason === 'NO_SCHEDULE' ? '일정 없음' : r.reason === 'VESSEL_TIME_OVERLAP' ? '선박 시간 중첩' : r.reason}</span></li>)}</ul>
        </div>
      )}
      <Sheet open={!!day} title={day ?? ''} onClose={() => setDay(null)}>
        {(byDate.get(day ?? '') ?? []).length === 0 ? <EmptyState reason="이 날은 일정이 없어요" action={manager ? <Button size="md" className="!w-auto" onClick={() => { setMulti(true); setPicked(new Set([day!])); setDay(null); }}>이 날 일정 열기</Button> : undefined} /> : (
          <ul className="space-y-3">{(byDate.get(day!) ?? []).map((s) => (
            <li key={s.id} className="rounded-md border border-neutral-100 p-3">
              <div className="row"><strong>{kstTime(s.departAt)} {s.productName}</strong><RemainingBadge remaining={s.remaining} display={display(s)} /></div>
              <div className="mt-1 text-sm text-neutral-600">{s.reserved}/{s.capacity}명 · {won(s.pricePerPerson)} · {SCHEDULE_STATUS_LABEL[s.status] ?? s.status} · {WEEKDAYS[new Date(s.departAt).getDay()]}</div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Button size="sm" variant="secondary" onClick={() => nav(`/manifest/${s.id}`)}>명부</Button>
                <Button size="sm" variant="secondary" onClick={() => nav(`/quick-booking?scheduleId=${s.id}`)}>전화 예약</Button>
                <Button size="sm" onClick={() => nav(`/departure/${s.id}`)}>출항 결정</Button>
              </div>
            </li>
          ))}</ul>
        )}
      </Sheet>
    </div>
  );
}
