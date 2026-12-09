import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState } from '@multtae/ui';
import { api } from '../lib/api';
import type { Business, Member, Policy, Settings } from '../lib/types';
import { formatPhone, ROLE_LABEL } from '../lib/format';
import { errMsg } from '../lib/errors';
import { useAuth, useCan } from '../context/auth';
import { ConfirmDialog, Field, Loading, PageHeader, QueryError, Segmented } from '../components/ui';

type Tab = 'ops' | 'policies' | 'members' | 'business' | 'display';

export default function SettingsPage() {
  const manager = useCan('MANAGER');
  const owner = useCan('OWNER');
  const [tab, setTab] = useState<Tab>(manager ? 'ops' : 'display');
  const tabs: { v: Tab; l: string }[] = [...(manager ? [{ v: 'ops' as Tab, l: '운영' }, { v: 'policies' as Tab, l: '환불 규정' }] : []), ...(owner ? [{ v: 'members' as Tab, l: '직원' }] : []), ...(manager ? [{ v: 'business' as Tab, l: '업체 정보' }] : []), { v: 'display', l: '화면' }];
  return (
    <div className="space-y-4">
      <PageHeader title="설정" />
      <div className="flex gap-2 overflow-x-auto" role="tablist">{tabs.map((t) => <button key={t.v} type="button" role="tab" className="chip shrink-0" aria-pressed={tab === t.v} onClick={() => setTab(t.v)}>{t.l}</button>)}</div>
      {tab === 'ops' && <OpsTab />}{tab === 'policies' && <PoliciesTab />}{tab === 'members' && <MembersTab />}{tab === 'business' && <BusinessTab />}{tab === 'display' && <DisplayTab />}
    </div>
  );
}

function OpsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/owner/settings') });
  const policies = useQuery({ queryKey: ['policies'], queryFn: () => api.get<Policy[]>('/owner/policies') });
  const [f, setF] = useState<Settings | null>(null);
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const save = useMutation({ mutationFn: () => api.patch<Settings>('/owner/settings', { confirmMode: f!.confirmMode, depositMode: f!.depositMode, depositRate: f!.depositRate, approvalTimeoutMin: f!.approvalTimeoutMin, defaultPolicyId: f!.defaultPolicyId }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['settings'] }) });
  if (q.isPending || !f) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  return (
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="예약 확정 방식" hint="승인 방식은 결제 후 사장님이 승인해야 확정돼요. 기한 내 미승인 시 자동 거절·전액 환불"><Segmented value={f.confirmMode} onChange={(v) => setF({ ...f, confirmMode: v })} options={[{ value: 'INSTANT', label: '즉시 확정' }, { value: 'APPROVAL', label: '승인 후 확정' }]} /></Field>
      {f.confirmMode === 'APPROVAL' && <Field label="승인 기한(분)"><input type="number" min={10} max={1440} value={f.approvalTimeoutMin} onChange={(e) => setF({ ...f, approvalTimeoutMin: Number(e.target.value) })} /></Field>}
      <Field label="선결제"><Segmented value={f.depositMode} onChange={(v) => setF({ ...f, depositMode: v })} options={[{ value: 'DEPOSIT_RATE', label: '예약금 비율' }, { value: 'FULL', label: '전액' }, { value: 'ONSITE_ALLOWED', label: '현장 허용' }]} /></Field>
      {f.depositMode !== 'FULL' && <Field label="예약금 비율(%)"><input type="number" min={0} max={100} value={f.depositRate} onChange={(e) => setF({ ...f, depositRate: Number(e.target.value) })} /></Field>}
      <Field label="기본 환불 규정"><select value={f.defaultPolicyId ?? ''} onChange={(e) => setF({ ...f, defaultPolicyId: e.target.value || null })}><option value="">선택</option>{policies.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      {save.isError && <p role="alert" className="text-status-closing">{errMsg(save.error)}</p>}{save.isSuccess && <p className="text-status-available">저장했어요</p>}
      <Button type="submit" loading={save.isPending}>저장</Button>
    </form>
  );
}

function PoliciesTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['policies'], queryFn: () => api.get<Policy[]>('/owner/policies') });
  const [edit, setEdit] = useState<{ id?: string; name: string; rules: { days_before: number; refund_pct: number }[]; isDefault: boolean } | null>(null);
  const save = useMutation({ mutationFn: () => (edit!.id ? api.patch(`/owner/policies/${edit!.id}`, { name: edit!.name, rules: edit!.rules, isDefault: edit!.isDefault }) : api.post('/owner/policies', { name: edit!.name, rules: edit!.rules, isDefault: edit!.isDefault })), onSuccess: () => { setEdit(null); void qc.invalidateQueries({ queryKey: ['policies'] }); } });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/owner/policies/${id}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ['policies'] }) });
  if (q.isPending) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-600">규정 변경은 새 예약부터 적용되고, 기존 예약은 예약 당시 규정을 따릅니다.</p>
      {q.data.map((p) => (
        <div key={p.id} className="card">
          <div className="row"><strong>{p.name}{p.isDefault ? ' (기본)' : ''}</strong><div className="flex gap-3 text-sm"><button type="button" className="underline" onClick={() => setEdit({ id: p.id, name: p.name, rules: p.rules, isDefault: p.isDefault })}>수정</button>{!p.isDefault && <button type="button" className="text-status-closing underline" onClick={() => del.mutate(p.id)}>삭제</button>}</div></div>
          <ul className="mt-1 text-sm">{[...p.rules].sort((a, b) => b.days_before - a.days_before).map((r, i) => <li key={i}>{r.days_before === 0 ? '당일' : `${r.days_before}일 전까지`} {r.refund_pct}% 환불</li>)}</ul>
        </div>
      ))}
      {del.isError && <p role="alert" className="text-status-closing">{errMsg(del.error)}</p>}
      {edit ? (
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="규정 이름"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
          {edit.rules.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <Field label="며칠 전까지 (0=당일)"><input type="number" min={0} max={365} value={r.days_before} onChange={(e) => setEdit({ ...edit, rules: edit.rules.map((x, j) => (j === i ? { ...x, days_before: Number(e.target.value) } : x)) })} /></Field>
              <Field label="환불 %"><input type="number" min={0} max={100} value={r.refund_pct} onChange={(e) => setEdit({ ...edit, rules: edit.rules.map((x, j) => (j === i ? { ...x, refund_pct: Number(e.target.value) } : x)) })} /></Field>
              <button type="button" aria-label="규칙 삭제" className="min-h-touch min-w-touch text-status-closing" onClick={() => setEdit({ ...edit, rules: edit.rules.filter((_, j) => j !== i) })}>×</button>
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" onClick={() => setEdit({ ...edit, rules: [...edit.rules, { days_before: 0, refund_pct: 0 }] })}>규칙 추가</Button>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-6 !w-6" checked={edit.isDefault} onChange={(e) => setEdit({ ...edit, isDefault: e.target.checked })} /> 기본 규정으로</label>
          {!edit.rules.some((r) => r.days_before === 0) && <p className="text-sm text-status-few-left">당일(0일) 규칙이 꼭 있어야 해요</p>}
          {save.isError && <p role="alert" className="text-status-closing">{errMsg(save.error)}</p>}
          <div className="grid grid-cols-2 gap-2"><Button type="button" size="md" variant="secondary" onClick={() => setEdit(null)}>취소</Button><Button type="submit" size="md" loading={save.isPending} disabled={!edit.rules.some((r) => r.days_before === 0)}>저장</Button></div>
        </form>
      ) : <Button variant="secondary" size="md" onClick={() => setEdit({ name: '', rules: [{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 70 }, { days_before: 1, refund_pct: 30 }, { days_before: 0, refund_pct: 0 }], isDefault: false })}>규정 추가</Button>}
    </div>
  );
}

function MembersTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['members'], queryFn: () => api.get<Member[]>('/owner/members') });
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'MANAGER' | 'STAFF'>('STAFF');
  const [rm, setRm] = useState<Member | null>(null);
  const add = useMutation({ mutationFn: () => api.post('/owner/members', { phone, role }), onSuccess: () => { setPhone(''); void qc.invalidateQueries({ queryKey: ['members'] }); } });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/owner/members/${id}`), onSuccess: () => { setRm(null); void qc.invalidateQueries({ queryKey: ['members'] }); } });
  if (q.isPending) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  return (
    <div className="space-y-3">
      <ul className="card divide-y divide-neutral-100 p-0">{q.data.map((m) => <li key={m.id} className="row px-4 py-3"><span><strong>{m.user.name ?? '이름 없음'}</strong> <span className="text-sm text-neutral-600">{formatPhone(m.user.phone.replace('+82', '0'))}</span></span><span className="flex items-center gap-3 text-sm">{ROLE_LABEL[m.role]}{m.role !== 'OWNER' && <button type="button" className="text-status-closing underline" onClick={() => setRm(m)}>삭제</button>}</span></li>)}</ul>
      <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Field label="직원 휴대폰 번호" hint="해당 번호로 로그인하면 이 업체가 보여요. 직원은 예약 승인·전화 예약·명부까지, 관리자는 설정까지 가능해요"><input type="tel" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} required /></Field>
        <Segmented value={role} onChange={setRole} options={[{ value: 'STAFF', label: '직원' }, { value: 'MANAGER', label: '관리자' }]} />
        {add.isError && <p role="alert" className="text-status-closing">{errMsg(add.error)}</p>}
        <Button type="submit" size="md" loading={add.isPending}>추가</Button>
      </form>
      <ConfirmDialog open={!!rm} title={`${rm?.user.name ?? '직원'}을 삭제할까요?`} body="이 업체에 더 접근할 수 없게 됩니다." confirmLabel="삭제" danger loading={del.isPending} onClose={() => setRm(null)} onConfirm={() => rm && del.mutate(rm.id)} />
    </div>
  );
}

function BusinessTab() {
  const { businessId } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['business', businessId], queryFn: () => api.get<Business>(`/owner/businesses/${businessId}`) });
  const [f, setF] = useState<Partial<Business> | null>(null);
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const save = useMutation({ mutationFn: () => api.patch(`/owner/businesses/${businessId}`, { name: f!.name, phone: f!.phone, portName: f!.portName || undefined, address: f!.address || undefined, description: f!.description || undefined, bizRegNo: f!.bizRegNo || undefined, meetingPoint: f!.meetingPoint?.name ? f!.meetingPoint : undefined, expectedVersion: q.data!.version }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['business', businessId] }) });
  if (q.isPending || !f) return <Loading />;
  if (q.isError) return <QueryError error={q.error} retry={q.refetch} />;
  return (
    <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-sm text-neutral-600">미니홈 주소: <code>/s/{q.data.slug}</code> · 상태 {q.data.status}</p>
      <Field label="업체명"><input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
      <Field label="대표 전화"><input value={f.phone ?? ''} onChange={(e) => setF({ ...f, phone: e.target.value })} required /></Field>
      <Field label="출항 항구"><input value={f.portName ?? ''} onChange={(e) => setF({ ...f, portName: e.target.value })} /></Field>
      <Field label="주소"><input value={f.address ?? ''} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      <Field label="집결 장소"><input value={f.meetingPoint?.name ?? ''} onChange={(e) => setF({ ...f, meetingPoint: { ...(f.meetingPoint ?? {}), name: e.target.value } })} placeholder="안흥항 물양장" /></Field>
      <Field label="집결 안내"><input value={f.meetingPoint?.note ?? ''} onChange={(e) => setF({ ...f, meetingPoint: { ...(f.meetingPoint ?? {}), note: e.target.value } })} placeholder="출항 30분 전 집결" /></Field>
      <Field label="사업자등록번호"><input value={f.bizRegNo ?? ''} onChange={(e) => setF({ ...f, bizRegNo: e.target.value })} placeholder="000-00-00000" /></Field>
      <Field label="소개"><textarea rows={3} value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      {save.isError && <p role="alert" className="text-status-closing">{errMsg(save.error)}</p>}{save.isSuccess && <p className="text-status-available">저장했어요</p>}
      <Button type="submit" loading={save.isPending}>저장</Button>
    </form>
  );
}

function DisplayTab() {
  const { user, reloadMe, logout } = useAuth();
  const nav = useNavigate();
  const [scale, setScale] = useState(user?.fontScale ?? 1);
  const save = useMutation({ mutationFn: (v: number) => api.patch('/me', { fontScale: v }), onSuccess: () => reloadMe() });
  const apply = (v: number) => { setScale(v); document.documentElement.dataset.fontScale = String(v); save.mutate(v); };
  return (
    <div className="space-y-4">
      <div className="card space-y-3"><Field label="글자 크기"><Segmented value={String(scale) as '1' | '2' | '3'} onChange={(v) => apply(Number(v))} options={[{ value: '1', label: '보통' }, { value: '2', label: '크게' }, { value: '3', label: '더 크게' }]} /></Field><p className="text-base">이 문장이 읽기 편한 크기인지 확인해 보세요.</p></div>
      <div className="card"><EmptyState reason="출항 결정 알림(Web Push)은 기기 검증 후 켜드릴게요. 지금은 앱 안 알림과 문자로 안내돼요." /></div>
      <Button variant="secondary" size="md" onClick={() => logout().then(() => nav('/login'))}>로그아웃</Button>
    </div>
  );
}
