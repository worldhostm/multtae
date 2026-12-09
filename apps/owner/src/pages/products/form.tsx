import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@multtae/ui';
import { productSchema } from '@multtae/shared';
import { api } from '../../lib/api';
import type { Policy, Product, Recurrence, Vessel } from '../../lib/types';
import { WEEKDAYS, ymdKst } from '../../lib/format';
import { errMsg } from '../../lib/errors';
import { Field, Loading, PageHeader, QueryError } from '../../components/ui';

type Form = { name: string; description: string; vesselId: string; species: string; departTime: string; returnTime: string; defaultCapacity: number; pricePerPerson: number; includes: string; policyId: string; isActive: boolean };
const empty: Form = { name: '', description: '', vesselId: '', species: '', departTime: '05:00', returnTime: '12:00', defaultCapacity: 10, pricePerPerson: 60000, includes: '미끼,채비,구명조끼', policyId: '', isActive: true };
const toForm = (p: Product): Form => ({ name: p.name, description: p.description ?? '', vesselId: p.vesselId, species: p.species.join(','), departTime: p.departTime, returnTime: p.returnTime, defaultCapacity: p.defaultCapacity, pricePerPerson: p.pricePerPerson, includes: p.includes.join(','), policyId: p.policyId ?? '', isActive: p.isActive });
const split = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export default function ProductFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const qc = useQueryClient();
  const product = useQuery({ queryKey: ['product', id], queryFn: () => api.get<Product>(`/owner/products/${id}`), enabled: !isNew });
  const vessels = useQuery({ queryKey: ['vessels'], queryFn: () => api.get<Vessel[]>('/owner/vessels') });
  const policies = useQuery({ queryKey: ['policies'], queryFn: () => api.get<Policy[]>('/owner/policies') });
  const [f, setF] = useState<Form>(empty);
  const [newVessel, setNewVessel] = useState<{ name: string; capacity: number } | null>(null);
  const [rec, setRec] = useState<{ weekdays: number[]; startDate: string; endDate: string; capacityOverride: string }>({ weekdays: [0, 6], startDate: ymdKst(), endDate: '', capacityOverride: '' });
  useEffect(() => { if (product.data) setF(toForm(product.data)); }, [product.data]);

  const body = () => ({ name: f.name, description: f.description || undefined, vesselId: f.vesselId, species: split(f.species), departTime: f.departTime, returnTime: f.returnTime, defaultCapacity: f.defaultCapacity, pricePerPerson: f.pricePerPerson, includes: split(f.includes), policyId: f.policyId || undefined, isActive: f.isActive });
  const save = useMutation({
    mutationFn: async () => {
      const parsed = productSchema.safeParse(body());
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', '));
      return isNew ? api.post<Product>('/owner/products', parsed.data) : api.patch<Product>(`/owner/products/${id}`, { ...parsed.data, expectedVersion: product.data?.version });
    },
    onSuccess: (p) => { void qc.invalidateQueries({ queryKey: ['products'] }); void qc.invalidateQueries({ queryKey: ['product', p.id] }); if (isNew) nav(`/products/${p.id}`, { replace: true }); },
  });
  const addVessel = useMutation({ mutationFn: () => api.post<Vessel>('/owner/vessels', newVessel), onSuccess: (v) => { void qc.invalidateQueries({ queryKey: ['vessels'] }); setF({ ...f, vesselId: v.id }); setNewVessel(null); } });
  const addRec = useMutation({
    mutationFn: () => api.post<Recurrence>(`/owner/products/${id}/recurrences`, { weekdays: rec.weekdays, startDate: rec.startDate, endDate: rec.endDate || undefined, capacityOverride: rec.capacityOverride ? Number(rec.capacityOverride) : undefined }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['product', id] }),
  });
  const delRec = useMutation({ mutationFn: (rid: string) => api.del(`/owner/products/${id}/recurrences/${rid}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ['product', id] }) });
  const gen = useMutation({ mutationFn: () => api.post<{ created: number; skipped: { date: string; reason: string }[] }>('/owner/schedules/generate', { productId: id, daysAhead: 60 }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['calendar'] }) });

  if (!isNew && product.isPending) return <Loading />;
  if (product.isError) return <QueryError error={product.error} retry={product.refetch} />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF({ ...f, [k]: v });

  return (
    <div className="space-y-4">
      <PageHeader title={isNew ? '출조 상품 등록' : '상품 수정'} back={() => nav('/products')} />
      <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="상품명"><input value={f.name} onChange={(e) => set('name', e.target.value)} required maxLength={80} placeholder="오전 우럭 출조" /></Field>
        <Field label="선박">
          <div className="flex gap-2">
            <select value={f.vesselId} onChange={(e) => set('vesselId', e.target.value)} required><option value="">선박 선택</option>{vessels.data?.map((v) => <option key={v.id} value={v.id}>{v.name} (정원 {v.capacity})</option>)}</select>
            <Button type="button" size="md" variant="secondary" className="!w-auto shrink-0" onClick={() => setNewVessel({ name: '', capacity: 12 })}>선박 추가</Button>
          </div>
          {newVessel && <div className="mt-2 grid grid-cols-[1fr_auto_auto] gap-2"><input placeholder="선박명" value={newVessel.name} onChange={(e) => setNewVessel({ ...newVessel, name: e.target.value })} /><input type="number" min={1} className="!w-24" value={newVessel.capacity} onChange={(e) => setNewVessel({ ...newVessel, capacity: Number(e.target.value) })} aria-label="정원" /><Button type="button" size="md" className="!w-auto" loading={addVessel.isPending} disabled={!newVessel.name} onClick={() => addVessel.mutate()}>저장</Button></div>}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="출항 시각"><input type="time" value={f.departTime} onChange={(e) => set('departTime', e.target.value)} required /></Field>
          <Field label="입항 시각"><input type="time" value={f.returnTime} onChange={(e) => set('returnTime', e.target.value)} required /></Field>
          <Field label="기본 정원"><input type="number" min={1} max={200} value={f.defaultCapacity} onChange={(e) => set('defaultCapacity', Number(e.target.value))} required /></Field>
          <Field label="1인 가격(원)"><input type="number" min={0} step={1000} value={f.pricePerPerson} onChange={(e) => set('pricePerPerson', Number(e.target.value))} required /></Field>
        </div>
        <Field label="대상 어종 (쉼표로 구분)"><input value={f.species} onChange={(e) => set('species', e.target.value)} placeholder="우럭, 광어" /></Field>
        <Field label="포함 사항 (쉼표로 구분)"><input value={f.includes} onChange={(e) => set('includes', e.target.value)} /></Field>
        <Field label="환불 규정" hint="비우면 업체 기본 규정을 사용해요"><select value={f.policyId} onChange={(e) => set('policyId', e.target.value)}><option value="">업체 기본 규정</option>{policies.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="설명"><textarea rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} /></Field>
        <label className="flex items-center gap-2 text-base"><input type="checkbox" className="size-6 !w-6" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} /> 판매 중</label>
        {save.isError && <p role="alert" className="text-status-closing">{errMsg(save.error)}</p>}
        {save.isSuccess && <p className="text-status-available">저장했어요</p>}
        <Button type="submit" loading={save.isPending}>{isNew ? '등록' : '저장'}</Button>
      </form>

      {!isNew && (
        <section className="card space-y-3">
          <h2 className="text-lg font-bold">반복 일정</h2>
          <ul className="space-y-1 text-base">{(product.data?.recurrences ?? []).map((r) => <li key={r.id} className="row"><span>{r.weekdays.map((w) => WEEKDAYS[w]).join(' ')} · {String(r.startDate).slice(0, 10)}{r.endDate ? ` ~ ${String(r.endDate).slice(0, 10)}` : ' ~'}{r.capacityOverride ? ` · 정원 ${r.capacityOverride}` : ''}</span><button type="button" className="min-h-touch text-sm text-status-closing underline" onClick={() => delRec.mutate(r.id)}>삭제</button></li>)}{!product.data?.recurrences?.length && <li className="text-neutral-600">아직 반복 일정이 없어요</li>}</ul>
          <div className="flex flex-wrap gap-2">{WEEKDAYS.map((w, i) => <button key={w} type="button" className="chip" aria-pressed={rec.weekdays.includes(i)} onClick={() => setRec({ ...rec, weekdays: rec.weekdays.includes(i) ? rec.weekdays.filter((x) => x !== i) : [...rec.weekdays, i].sort() })}>{w}</button>)}</div>
          <div className="grid grid-cols-3 gap-2"><Field label="시작일"><input type="date" value={rec.startDate} onChange={(e) => setRec({ ...rec, startDate: e.target.value })} /></Field><Field label="종료일(선택)"><input type="date" value={rec.endDate} onChange={(e) => setRec({ ...rec, endDate: e.target.value })} /></Field><Field label="정원(선택)"><input type="number" min={1} value={rec.capacityOverride} onChange={(e) => setRec({ ...rec, capacityOverride: e.target.value })} /></Field></div>
          {addRec.isError && <p role="alert" className="text-status-closing">{errMsg(addRec.error)}</p>}
          <div className="grid grid-cols-2 gap-2"><Button size="md" variant="secondary" loading={addRec.isPending} disabled={rec.weekdays.length === 0} onClick={() => addRec.mutate()}>반복 추가</Button><Button size="md" loading={gen.isPending} onClick={() => gen.mutate()}>60일 일정 생성</Button></div>
          {gen.data && <p className="text-sm text-status-available">생성 {gen.data.created}건{gen.data.skipped.length ? ` · 건너뜀 ${gen.data.skipped.length}건 (${gen.data.skipped.slice(0, 3).map((s) => `${s.date} ${s.reason}`).join(', ')})` : ''}</p>}
        </section>
      )}
    </div>
  );
}
