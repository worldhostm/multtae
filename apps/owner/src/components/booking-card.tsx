import { Link } from 'react-router';
import { BookingStatusBadge } from '@multtae/ui';
import type { BookingView } from '../lib/types';
import { dateLabel, kstTime, maskPhone, PAYMENT_METHOD_LABEL, SOURCE_LABEL, won } from '../lib/format';

export function BookingCard({ b, actions, selected, onSelect }: { b: BookingView; actions?: React.ReactNode; selected?: boolean; onSelect?: () => void }) {
  const inner = (
    <>
      <div className="row">
        <div className="flex items-center gap-2"><BookingStatusBadge status={b.status} /><span className="text-xs text-neutral-600">{SOURCE_LABEL[b.source]} · {b.bookingNo}</span></div>
        <span className="text-sm font-semibold">{b.partySize}명</span>
      </div>
      <div className="mt-2 text-lg font-bold">{b.guestName ?? '이름 없음'} <span className="text-base font-normal text-neutral-600">{maskPhone(b.guestPhone)}</span></div>
      {b.schedule && <div className="text-base">{dateLabel(b.schedule.date)} {kstTime(b.schedule.departAt)} · {b.schedule.productName}</div>}
      <div className="mt-1 text-sm text-neutral-600">{PAYMENT_METHOD_LABEL[b.paymentMethod]} · 결제 {won(b.amounts.paid)} / 총 {won(b.amounts.total)}{b.amounts.refunded ? ` · 환불 ${won(b.amounts.refunded)}` : ''}</div>
      {b.status === 'PENDING_APPROVAL' && b.approvalExpiresAt && <div className="mt-1 text-sm font-semibold text-status-few-left">승인 기한 {kstTime(b.approvalExpiresAt)}</div>}
    </>
  );
  return (
    <article className={`card ${selected ? 'outline-2 outline-brand-primary' : ''}`}>
      {onSelect ? <button type="button" onClick={onSelect} className="w-full text-left">{inner}</button> : <Link to={`/bookings/${b.id}`} className="block">{inner}</Link>}
      {actions && <div className="mt-3 grid grid-cols-2 gap-2">{actions}</div>}
    </article>
  );
}
