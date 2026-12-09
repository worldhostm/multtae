import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@multtae/ui';
import { businessCreateSchema } from '@multtae/shared';
import { api, tokenStore } from '../lib/api';
import type { Business, Product, Vessel } from '../lib/types';
import { formatPhone } from '../lib/format';
import { errMsg } from '../lib/errors';
import { useAuth } from '../context/auth';
import { Field, PageHeader } from '../components/ui';

export default function OnboardingPage() {
  const nav = useNavigate();
  const { selectBusiness, reloadMe, user } = useAuth();
  const [step, setStep] = useState(1);
  const [biz, setBiz] = useState({ name: '', slug: '', phone: user?.phone ? formatPhone(user.phone.replace('+82', '0')) : '', portName: '', address: '', meetingPoint: '', bizRegNo: '' });
  const [vessel, setVessel] = useState({ name: '', capacity: 12 });
  const [prod, setProd] = useState({ name: '오전 출조', departTime: '05:00', returnTime: '12:00', defaultCapacity: 12, pricePerPerson: 60000, species: '' });
  const [created, setCreated] = useState<{ business?: Business; vessel?: Vessel; product?: Product }>({});

  const s1 = useMutation({
    mutationFn: async () => {
      const parsed = businessCreateSchema.safeParse({ name: biz.name, slug: biz.slug, types: ['FISHING_BOAT'], phone: biz.phone, portName: biz.portName || undefined, address: biz.address || undefined, meetingPoint: biz.meetingPoint ? { name: biz.meetingPoint } : undefined, bizRegNo: biz.bizRegNo || undefined });
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', '));
      return api.post<Business>('/owner/businesses', parsed.data);
    },
    onSuccess: async (b) => { setCreated({ business: b }); tokenStore.setBusinessId(b.id); selectBusiness(b.id); await reloadMe(); setStep(2); },
  });
  const s2 = useMutation({ mutationFn: () => api.post<Vessel>('/owner/vessels', vessel), onSuccess: (v) => { setCreated((c) => ({ ...c, vessel: v })); setStep(3); } });
  const s3 = useMutation({
    mutationFn: () => api.post<Product>('/owner/products', { name: prod.name, vesselId: created.vessel!.id, species: prod.species.split(',').map((s) => s.trim()).filter(Boolean), departTime: prod.departTime, returnTime: prod.returnTime, defaultCapacity: prod.defaultCapacity, pricePerPerson: prod.pricePerPerson, includes: [] }),
    onSuccess: (p) => { setCreated((c) => ({ ...c, product: p })); setStep(4); },
  });
  const s4 = useMutation({ mutationFn: () => api.post(`/owner/businesses/${created.business!.id}/submit-review`, {}), onSuccess: () => setStep(5) });

  return (
    <main className="mx-auto max-w-lg p-6">
      <PageHeader title="입점 신청" />
      <ol className="mb-6 flex gap-2 text-sm" aria-label="진행 단계">{['업체', '선박', '상품', '심사'].map((l, i) => <li key={l} className={`flex-1 rounded-full py-1 text-center font-semibold ${step > i ? 'bg-brand-primary text-brand-on-primary' : 'bg-neutral-100 text-neutral-600'}`}>{i + 1}. {l}</li>)}</ol>
      {step === 1 && (
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); s1.mutate(); }}>
          <Field label="업체명"><input value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} required placeholder="태안 바다호" /></Field>
          <Field label="미니홈 주소(영문·숫자·하이픈)" hint={`고객이 받는 링크: /s/${biz.slug || 'my-boat'}`}><input value={biz.slug} onChange={(e) => setBiz({ ...biz, slug: e.target.value.toLowerCase() })} required pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" placeholder="taean-badaho" /></Field>
          <Field label="대표 전화" hint="이 번호로 인증하면 대리 등록된 업체도 넘겨받을 수 있어요"><input type="tel" value={biz.phone} onChange={(e) => setBiz({ ...biz, phone: formatPhone(e.target.value) })} required /></Field>
          <Field label="출항 항구"><input value={biz.portName} onChange={(e) => setBiz({ ...biz, portName: e.target.value })} placeholder="안흥항" /></Field>
          <Field label="주소"><input value={biz.address} onChange={(e) => setBiz({ ...biz, address: e.target.value })} /></Field>
          <Field label="집결 장소"><input value={biz.meetingPoint} onChange={(e) => setBiz({ ...biz, meetingPoint: e.target.value })} placeholder="안흥항 물양장" /></Field>
          <Field label="사업자등록번호" hint="심사 요청 전까지 입력해 주세요"><input value={biz.bizRegNo} onChange={(e) => setBiz({ ...biz, bizRegNo: e.target.value })} placeholder="000-00-00000" /></Field>
          {s1.isError && <p role="alert" className="text-status-closing">{errMsg(s1.error)}</p>}
          <Button type="submit" loading={s1.isPending}>다음</Button>
        </form>
      )}
      {step === 2 && (
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); s2.mutate(); }}>
          <Field label="선박명"><input value={vessel.name} onChange={(e) => setVessel({ ...vessel, name: e.target.value })} required placeholder="바다 1호" /></Field>
          <Field label="정원"><input type="number" min={1} max={200} value={vessel.capacity} onChange={(e) => setVessel({ ...vessel, capacity: Number(e.target.value) })} required /></Field>
          {s2.isError && <p role="alert" className="text-status-closing">{errMsg(s2.error)}</p>}
          <Button type="submit" loading={s2.isPending}>다음</Button>
        </form>
      )}
      {step === 3 && (
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); s3.mutate(); }}>
          <Field label="상품명"><input value={prod.name} onChange={(e) => setProd({ ...prod, name: e.target.value })} required /></Field>
          <div className="grid grid-cols-2 gap-2"><Field label="출항"><input type="time" value={prod.departTime} onChange={(e) => setProd({ ...prod, departTime: e.target.value })} /></Field><Field label="입항"><input type="time" value={prod.returnTime} onChange={(e) => setProd({ ...prod, returnTime: e.target.value })} /></Field><Field label="정원"><input type="number" min={1} value={prod.defaultCapacity} onChange={(e) => setProd({ ...prod, defaultCapacity: Number(e.target.value) })} /></Field><Field label="1인 가격"><input type="number" min={0} step={1000} value={prod.pricePerPerson} onChange={(e) => setProd({ ...prod, pricePerPerson: Number(e.target.value) })} /></Field></div>
          <Field label="대상 어종(쉼표)"><input value={prod.species} onChange={(e) => setProd({ ...prod, species: e.target.value })} placeholder="우럭, 광어" /></Field>
          {s3.isError && <p role="alert" className="text-status-closing">{errMsg(s3.error)}</p>}
          <div className="grid grid-cols-2 gap-2"><Button type="button" variant="secondary" onClick={() => setStep(4)}>나중에</Button><Button type="submit" loading={s3.isPending}>다음</Button></div>
        </form>
      )}
      {step === 4 && (
        <div className="card space-y-3">
          <p className="text-lg">정보가 준비되었어요. 운영자 심사를 요청하면 승인 후 미니홈이 열립니다.</p>
          <p className="text-sm text-neutral-600">사업자등록번호와 선박이 없으면 요청이 거절돼요. 설정에서 보완한 뒤 다시 요청할 수 있어요.</p>
          {s4.isError && <p role="alert" className="text-status-closing">{errMsg(s4.error)}</p>}
          <div className="grid grid-cols-2 gap-2"><Button variant="secondary" onClick={() => nav('/today')}>나중에 요청</Button><Button loading={s4.isPending} onClick={() => s4.mutate()}>심사 요청</Button></div>
        </div>
      )}
      {step === 5 && (
        <div className="card space-y-3">
          <p className="text-xl font-bold">심사 요청을 보냈어요</p>
          <p className="text-base">운영자가 확인하면 미니홈 <code>/s/{created.business?.slug}</code>이 열리고 예약을 받을 수 있어요. 그동안 상품·반복 일정을 미리 등록해 두세요.</p>
          <Button onClick={() => nav('/products')}>상품·일정 등록하기</Button>
        </div>
      )}
    </main>
  );
}
