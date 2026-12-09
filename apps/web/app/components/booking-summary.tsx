import type { BookingView } from '@multtae/api-client';
import { dateLabel, kstTime, won } from '../../lib/format';

export function BookingSummary({ b }: { b: BookingView }) {
  return (
    <div className="card space-y-1">
      <div className="text-sm text-neutral-600">{b.business?.name}</div>
      <div className="text-lg font-bold">{b.schedule?.productName}</div>
      {b.schedule && <div>{dateLabel(b.schedule.date)} {kstTime(b.schedule.departAt)} 출항 · {b.partySize}명</div>}
      <div className="row border-t border-neutral-100 pt-2 text-sm"><span>총 {won(b.amounts.total)}</span><strong>{b.amounts.deposit < b.amounts.total ? `선결제 ${won(b.amounts.deposit)} · 현장 ${won(b.amounts.onsite)}` : `결제 ${won(b.amounts.deposit)}`}</strong></div>
    </div>
  );
}
