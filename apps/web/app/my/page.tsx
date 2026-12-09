'use client';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { BookingStatusBadge, Button, EmptyState } from '@multtae/ui';
import type { BookingView } from '@multtae/api-client';
import { api } from '../../lib/api';
import { dateLabel, kstTime, won } from '../../lib/format';
import { useAuth } from '../providers';
import { Loading, PageHeader, QueryError } from '../components/ui';

export default function MyPage() {
  const { user, ready, logout } = useAuth();
  const q = useInfiniteQuery({ queryKey: ['my-bookings'], enabled: !!user, initialPageParam: null as string | null, queryFn: ({ pageParam }) => api.get<{ items: BookingView[]; nextCursor: string | null }>(`/bookings?limit=20${pageParam ? `&cursor=${pageParam}` : ''}`), getNextPageParam: (l) => l.nextCursor });
  if (!ready) return <main className="container pt-4"><Loading /></main>;
  if (!user) return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="내 예약" back="/" />
      <Link href="/my/lookup" className="card block space-y-1"><strong className="text-lg">예약번호로 확인</strong><p className="text-sm text-neutral-600">비회원 예약은 예약번호 + 휴대폰 인증으로 확인해요</p></Link>
      <Link href="/login?next=/my" className="card block space-y-1"><strong className="text-lg">로그인해서 전부 보기</strong><p className="text-sm text-neutral-600">같은 번호로 한 비회원 예약도 함께 보여요</p></Link>
    </main>
  );
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="내 예약" back="/" right={<button type="button" onClick={() => void logout()} className="min-h-touch text-sm text-neutral-600 underline">로그아웃</button>} />
      {q.isPending ? <Loading /> : q.isError ? <QueryError error={q.error} retry={q.refetch} /> : items.length === 0 ? <EmptyState reason="아직 예약이 없어요" /> : (
        <ul className="space-y-2">{items.map((b) => (
          <li key={b.id}><Link href={`/my/${b.id}`} className="card block space-y-1">
            <div className="row"><strong>{b.business?.name}</strong><BookingStatusBadge status={b.status} /></div>
            {b.schedule && <div className="text-base">{dateLabel(b.schedule.date)} {kstTime(b.schedule.departAt)} · {b.partySize}명</div>}
            <div className="text-sm text-neutral-600">{b.bookingNo} · {won(b.amounts.total)}</div>
          </Link></li>
        ))}</ul>
      )}
      {q.hasNextPage && <Button size="md" variant="secondary" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>더 보기</Button>}
    </main>
  );
}
