'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@multtae/ui';
import type { BookingView } from '@multtae/api-client';
import { api, authFor } from '../../../../lib/api';
import { formatPhone, localPhone } from '../../../../lib/format';
import { errCode, errMsg } from '../../../../lib/errors';
import { mmss, useCountdown } from '../../../../lib/clock';
import { useAuth } from '../../../providers';
import { Field, Loading, PageHeader, QueryError } from '../../../components/ui';
import { BookingSummary } from '../../../components/booking-summary';

export default function DetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api.get<BookingView>(`/bookings/${id}`, authFor(id)) });
  const left = useCountdown(q.data?.holdExpiresAt);
  const [name, setName] = useState('');
  const [pax, setPax] = useState<{ name: string; phone: string }[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!q.data) return;
    setName((n) => n || q.data.guestName || user?.name || '');
    setPax((p) => (p.length ? p : Array.from({ length: q.data.partySize }, (_, i) => ({ name: i === 0 ? q.data.guestName ?? '' : '', phone: i === 0 ? localPhone(q.data.guestPhone) : '' }))));
  }, [q.data, user]);
  const save = useMutation({
    mutationFn: () => api.patch<BookingView>(`/bookings/${id}/details`, { guestName: name, passengers: pax.map((p, i) => ({ name: p.name || (i === 0 ? name : `동행 ${i}`), phone: p.phone ? p.phone : undefined, isLeader: i === 0 })), requestNote: note || undefined, expectedVersion: q.data?.version }, authFor(id)),
    onSuccess: (b) => router.push(b.amounts.deposit > 0 ? `/book/${id}/pay` : `/book/${id}/done`),
  });
  if (q.isPending) return <main className="container pt-4"><Loading /></main>;
  if (q.isError) return <main className="container pt-4"><QueryError error={q.error} retry={q.refetch} />{errCode(q.error) === 'FORBIDDEN' && <p className="mt-3 text-sm"><Link href="/my/lookup" className="underline">예약번호로 다시 인증하기</Link></p>}</main>;
  const b = q.data;
  if (b.status !== 'HELD' && b.status !== 'PENDING_PAYMENT') { router.replace(b.status === 'EXPIRED' ? `/s/${b.business?.slug}/book` : `/my/${id}`); return null; }
  const expired = left === 0;
  return (
    <main className="container space-y-4 pb-32">
      <PageHeader title="예약 정보 입력" right={left !== null && <span role="timer" aria-live="polite" className={`rounded-full px-3 py-1 text-sm font-bold ${left < 120_000 ? 'bg-status-closing-bg text-status-closing' : 'bg-status-few-left-bg text-status-few-left'}`}>{expired ? '시간 만료' : `자리 확보 ${mmss(left)}`}</span>} />
      <BookingSummary b={b} />
      {expired ? <div className="card space-y-3"><p className="text-lg font-bold">자리 확보 시간이 끝났어요</p><p className="text-neutral-600">다른 분이 예약할 수 있도록 자리를 풀었어요. 다시 골라 주세요.</p><Link href={`/s/${b.business?.slug}/book`} className="inline-flex h-cta w-full items-center justify-center rounded-md bg-brand-primary font-bold text-brand-on-primary">날짜 다시 고르기</Link></div> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="예약자 이름"><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="name" /></Field>
          <section className="space-y-2"><h2 className="text-base font-bold">탑승자 {b.partySize}명 <span className="text-sm font-normal text-neutral-600">(승선 명부용 · 나중에 수정 가능)</span></h2>
            {pax.map((p, i) => <div key={i} className="grid grid-cols-2 gap-2"><input placeholder={i === 0 ? '대표(예약자)' : `탑승자 ${i + 1} 이름`} value={p.name} onChange={(e) => setPax(pax.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} maxLength={40} /><input type="tel" placeholder="연락처(선택)" value={p.phone} onChange={(e) => setPax(pax.map((x, j) => (j === i ? { ...x, phone: formatPhone(e.target.value) } : x)))} /></div>)}
          </section>
          <Field label="요청 사항 (선택)"><textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="초보 2명 포함, 멀미약 필요 등" /></Field>
          {save.isError && <p role="alert" className="text-status-closing">{errMsg(save.error)}</p>}
          <div className="sticky-cta"><div className="container !px-0"><Button type="submit" loading={save.isPending}>{b.amounts.deposit > 0 ? '결제하러 가기' : '예약 요청하기'}</Button></div></div>
        </form>
      )}
    </main>
  );
}
