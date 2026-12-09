'use client';
import Link from 'next/link';
import { useAuth } from './providers';

export function HomeActions() {
  const { user, ready } = useAuth();
  return (
    <nav className="grid gap-2" aria-label="바로가기">
      <Link href="/my" className="card row text-lg font-bold"><span>내 예약</span><span className="text-sm font-normal text-neutral-600">{ready && user ? `${user.name ?? '회원'}님` : '예약번호·휴대폰으로 확인'}</span></Link>
      {ready && !user && <Link href="/login" className="card row text-lg font-bold"><span>로그인</span><span className="text-sm font-normal text-neutral-600">휴대폰 인증 한 번으로 끝</span></Link>}
    </nav>
  );
}
