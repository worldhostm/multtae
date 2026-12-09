import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState } from '@multtae/ui';
import { api } from '../lib/api';
import type { Product } from '../lib/types';
import { WEEKDAYS, won } from '../lib/format';
import { errMsg } from '../lib/errors';
import { useCan } from '../context/auth';
import { Loading, PageHeader, QueryError } from '../components/ui';

export default function ProductsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const manager = useCan('MANAGER');
  const q = useQuery({ queryKey: ['products'], queryFn: () => api.get<Product[]>('/owner/products') });
  const gen = useMutation({ mutationFn: () => api.post<{ created: number; skipped: { date: string; reason: string }[] }>('/owner/schedules/generate', { daysAhead: 60 }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['calendar'] }) });
  const dup = useMutation({ mutationFn: (id: string) => api.post<Product>(`/owner/products/${id}/duplicate`), onSuccess: (p) => { void qc.invalidateQueries({ queryKey: ['products'] }); nav(`/products/${p.id}`); } });
  if (q.isPending) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  return (
    <div className="space-y-4">
      <PageHeader title="상품·일정" right={manager ? <Button size="md" className="!w-auto" onClick={() => nav('/products/new')}>상품 등록</Button> : undefined} />
      {manager && (
        <div className="card row">
          <div><strong>반복 일정 → 60일 일정 생성</strong><p className="text-sm text-neutral-600">매일 03시에 자동 실행돼요. 지금 바로 만들 수도 있어요.</p>{gen.data && <p className="text-sm text-status-available">생성 {gen.data.created}건{gen.data.skipped.length ? ` · 건너뜀 ${gen.data.skipped.length}건(선박 시간 중첩 등)` : ''}</p>}{gen.isError && <p className="text-sm text-status-closing">{errMsg(gen.error)}</p>}</div>
          <Button size="md" variant="secondary" className="!w-auto" loading={gen.isPending} onClick={() => gen.mutate()}>지금 생성</Button>
        </div>
      )}
      {q.data.length === 0 ? <EmptyState reason="아직 상품이 없어요" action={manager ? <Button size="md" className="!w-auto" onClick={() => nav('/products/new')}>첫 출조 상품 만들기</Button> : undefined} /> : (
        <div className="grid gap-2 md:grid-cols-2">
          {q.data.map((p) => (
            <article key={p.id} className={`card ${p.isActive ? '' : 'opacity-60'}`}>
              <div className="row"><Link to={manager ? `/products/${p.id}` : '#'} className="text-lg font-bold">{p.name}</Link><span className="text-sm">{p.isActive ? '판매 중' : '비활성'}</span></div>
              <div className="text-base">{p.departTime}~{p.returnTime} · 정원 {p.defaultCapacity} · {won(p.pricePerPerson)}</div>
              <div className="text-sm text-neutral-600">{p.vessel?.name} · {p.species.join(', ') || '어종 미지정'} · 규정 {p.policy?.name ?? '업체 기본'}</div>
              <div className="mt-1 text-sm text-neutral-600">{p.recurrences?.length ? p.recurrences.map((r) => r.weekdays.map((w) => WEEKDAYS[w]).join('')).join(' / ') + ' 반복' : '반복 일정 없음'}</div>
              {manager && <div className="mt-2 grid grid-cols-2 gap-2"><Button size="sm" variant="secondary" onClick={() => nav(`/products/${p.id}`)}>수정·반복 일정</Button><Button size="sm" variant="ghost" loading={dup.isPending} onClick={() => dup.mutate(p.id)}>복사</Button></div>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
