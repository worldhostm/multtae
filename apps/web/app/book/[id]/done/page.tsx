'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BookingStatusBadge } from '@multtae/ui';
import type { BookingView } from '@multtae/api-client';
import { api, authFor } from '../../../../lib/api';
import { kstDateTime } from '../../../../lib/format';
import { useBookingRealtime } from '../../../../lib/socket';
import { Loading, PageHeader, QueryError } from '../../../components/ui';
import { BookingSummary } from '../../../components/booking-summary';

export default function DonePage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api.get<BookingView>(`/bookings/${id}`, authFor(id)), refetchInterval: (s) => (s.state.data?.status === 'PAYMENT_PROCESSING' ? 3000 : false) });
  useBookingRealtime(id, () => void q.refetch());
  if (q.isPending) return <main className="container pt-4"><Loading /></main>;
  if (q.isError) return <main className="container pt-4"><QueryError error={q.error} retry={q.refetch} /></main>;
  const b = q.data;
  const headline = b.status === 'CONFIRMED' ? '예약이 확정되었어요' : b.status === 'PENDING_APPROVAL' ? '사장님 승인을 기다리고 있어요' : b.status === 'PAYMENT_PROCESSING' ? '결제 결과를 확인하고 있어요' : b.status === 'HELD' || b.status === 'PENDING_PAYMENT' ? '결제가 아직 끝나지 않았어요' : '예약 상태가 바뀌었어요';
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="예약 완료" />
      <section className="card space-y-2 text-center">
        <BookingStatusBadge status={b.status} />
        <h2 className="text-2xl font-bold">{headline}</h2>
        <p className="font-mono text-lg">{b.bookingNo}</p>
        {b.status === 'PENDING_APPROVAL' && b.approvalExpiresAt && <p className="text-sm text-neutral-600">{kstDateTime(b.approvalExpiresAt)}까지 승인되지 않으면 전액 자동 환불돼요.</p>}
        {(b.status === 'HELD' || b.status === 'PENDING_PAYMENT') && <Link href={`/book/${id}/pay`} className="inline-flex h-cta w-full items-center justify-center rounded-md bg-brand-primary font-bold text-brand-on-primary">결제 이어서 하기</Link>}
      </section>
      <BookingSummary b={b} />
      {b.business?.meetingPoint?.name && <section className="card"><h3 className="text-base font-bold">집결 장소</h3><p>{b.business.meetingPoint.name}</p>{b.business.meetingPoint.note && <p className="text-sm text-neutral-600">{b.business.meetingPoint.note}</p>}</section>}
      <p className="text-sm text-neutral-600">예약번호와 안내를 문자로 보냈어요. 출항 전날 날씨 결정도 문자로 알려드려요.</p>
      <div className="grid gap-2"><Link href={`/my/${id}`} className="inline-flex min-h-touch items-center justify-center rounded-md bg-neutral-100 font-bold">예약 상세 · 취소/환불 규정</Link><Link href="/" className="inline-flex min-h-touch items-center justify-center rounded-md font-semibold text-brand-primary">홈으로</Link></div>
    </main>
  );
}
