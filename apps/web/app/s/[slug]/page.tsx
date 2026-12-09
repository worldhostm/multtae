import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { API_URL } from '../../../lib/api';
import { won } from '../../../lib/format';
import { PolicyTable } from '../../components/ui';

interface Biz { id: string; name: string; slug: string; description: string | null; phone: string; portName: string | null; address: string | null; meetingPoint: { name?: string; note?: string } | null; confirmMode: 'INSTANT' | 'APPROVAL'; depositMode: string; depositRate: number;
  products: { id: string; name: string; description: string | null; images: string[]; species: string[]; departTime: string; returnTime: string; defaultCapacity: number; pricePerPerson: number; includes: string[]; vessel: { name: string; capacity: number }; policy: { name: string; rules: { days_before: number; refund_pct: number }[] } | null }[] }

async function load(slug: string): Promise<Biz | null> {
  const r = await fetch(`${API_URL}/public/businesses/${slug}`, { next: { revalidate: 60 } });
  return r.ok ? ((await r.json()) as Biz) : null;
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = await load((await params).slug);
  if (!b) return { title: '업체를 찾을 수 없어요' };
  const min = Math.min(...b.products.map((p) => p.pricePerPerson));
  const desc = `${b.portName ?? ''} 출항 · ${b.products.length}개 출조 상품${Number.isFinite(min) ? ` · ${won(min)}부터` : ''}`;
  return { title: b.name, description: desc, openGraph: { title: `${b.name} 예약`, description: desc, type: 'website' } };
}

export default async function MiniHome({ params }: { params: Promise<{ slug: string }> }) {
  const b = await load((await params).slug);
  if (!b) notFound();
  return (
    <main className="container space-y-6 pb-28 pt-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{b.name}</h1>
        <p className="text-neutral-600">{[b.portName && `${b.portName} 출항`, b.address].filter(Boolean).join(' · ')}</p>
        {b.description && <p className="text-base">{b.description}</p>}
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-neutral-100 px-3 py-1">{b.confirmMode === 'INSTANT' ? '결제 즉시 확정' : '사장님 승인 후 확정'}</span>
          <span className="rounded-full bg-neutral-100 px-3 py-1">{b.depositMode === 'FULL' ? '전액 선결제' : b.depositMode === 'ONSITE_ALLOWED' ? '현장 결제 가능' : `예약금 ${b.depositRate}%`}</span>
        </div>
      </header>
      <section className="space-y-3" aria-labelledby="products">
        <h2 id="products" className="text-lg font-bold">출조 상품</h2>
        {b.products.map((p) => (
          <article key={p.id} className="card space-y-2">
            <div className="row"><h3 className="text-lg font-bold">{p.name}</h3><strong className="text-brand-primary">{won(p.pricePerPerson)}<span className="text-sm font-normal text-neutral-600">/1인</span></strong></div>
            <p className="text-base">{p.departTime} 출항 · {p.returnTime} 입항 · {p.vessel.name} 정원 {p.defaultCapacity}명</p>
            {p.species.length > 0 && <p className="text-sm text-neutral-600">어종 {p.species.join(', ')}</p>}
            {p.includes.length > 0 && <p className="text-sm text-neutral-600">포함 {p.includes.join(', ')}</p>}
            {p.description && <p className="text-sm">{p.description}</p>}
            <PolicyTable rules={p.policy?.rules} />
          </article>
        ))}
      </section>
      {b.meetingPoint?.name && <section className="card"><h2 className="text-base font-bold">집결 장소</h2><p>{b.meetingPoint.name}</p>{b.meetingPoint.note && <p className="text-sm text-neutral-600">{b.meetingPoint.note}</p>}</section>}
      <section className="text-sm text-neutral-600">문의 <a href={`tel:${b.phone}`} className="font-semibold text-brand-primary underline">{b.phone}</a> · <Link href="/my" className="underline">내 예약 확인</Link></section>
      <div className="sticky-cta"><div className="container !px-0"><Link href={`/s/${b.slug}/book`} className="inline-flex h-cta w-full items-center justify-center rounded-md bg-brand-primary text-lg font-bold text-brand-on-primary">날짜 보고 예약하기</Link></div></div>
    </main>
  );
}
