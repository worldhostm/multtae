import Link from 'next/link';
import { API_URL } from '../lib/api';
import { HomeActions } from './home-actions';

export const revalidate = 300;
export default async function Home() {
  let message = '업체가 보내준 미니홈 링크로 예약을 시작해 주세요.';
  try { const r = await fetch(`${API_URL}/public/home`, { next: { revalidate: 300 } }); if (r.ok) message = ((await r.json()) as { message: string }).message; } catch { /* API 미기동 */ }
  return (
    <main className="container flex min-h-screen flex-col justify-center gap-8 py-10">
      <section className="space-y-3">
        <p className="text-sm font-semibold text-brand-primary">물때예약</p>
        <h1 className="text-3xl font-bold leading-tight">전화 대신 링크로,<br />낚시배 자리를 잡아요</h1>
        <p className="text-base text-neutral-600">{message}</p>
      </section>
      <HomeActions />
      <p className="text-xs text-neutral-400">지역 탐색·검색·민박은 2단계에서 열립니다. <Link href="/s/taean-badaho" className="underline">예시 미니홈 보기</Link></p>
    </main>
  );
}
