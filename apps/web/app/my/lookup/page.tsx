'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { session } from '../../../lib/api';
import { Field, PageHeader, PhoneOtpForm } from '../../components/ui';

export default function LookupPage() {
  const router = useRouter();
  const [bookingNo, setBookingNo] = useState('');
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="예약번호로 확인" back="/my" />
      <p className="text-sm text-neutral-600">문자로 받은 예약번호와 예약 때 인증한 휴대폰 번호가 필요해요. (11.1: 번호만으로는 조회되지 않아요)</p>
      <Field label="예약번호"><input value={bookingNo} onChange={(e) => setBookingNo(e.target.value.toUpperCase())} placeholder="MT-241209-0001" required className="font-mono" /></Field>
      <PhoneOtpForm purpose="LOOKUP" submitLabel="예약 확인" extra={() => ({ bookingNo: bookingNo.trim() })} onVerified={(r) => { session.setBookingToken(r.bookingId as string, r.bookingToken as string); router.push(`/my/${r.bookingId}`); }} />
    </main>
  );
}
