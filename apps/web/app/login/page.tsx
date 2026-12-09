'use client';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { session, type Me } from '../../lib/api';
import { useAuth } from '../providers';
import { PageHeader, PhoneOtpForm } from '../components/ui';

function LoginInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const { setSession } = useAuth();
  const next = sp.get('next') && sp.get('next')!.startsWith('/') ? sp.get('next')! : '/my';
  return (
    <main className="container space-y-4 pb-10">
      <PageHeader title="로그인" back="/" />
      <p className="text-sm text-neutral-600">휴대폰 인증만으로 가입·로그인이 끝나요. 비밀번호는 없어요.</p>
      <PhoneOtpForm purpose="SIGNUP" submitLabel="로그인" onVerified={(r) => { session.setAccess(r.accessToken as string); setSession(r.accessToken as string, r.user as Me); router.replace(next); }} />
      <p className="text-xs text-neutral-400">인증 시 <a className="underline" href="#">이용약관</a>과 <a className="underline" href="#">개인정보 처리방침</a>에 동의하는 것으로 봅니다. 로그인 상태는 이 기기에서 30일 유지돼요.</p>
    </main>
  );
}
export default function LoginPage() { return <Suspense><LoginInner /></Suspense>; }
