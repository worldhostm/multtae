import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@multtae/ui';
import { useAuth } from '../context/auth';
import { ROLE_LABEL } from '../lib/format';

export default function SelectBusinessPage() {
  const { user, selectBusiness, logout } = useAuth();
  const nav = useNavigate();
  const memberships = user?.memberships ?? [];
  useEffect(() => {
    if (!user) return;
    if (memberships.length === 0) nav('/onboarding', { replace: true });
    else if (memberships.length === 1) { selectBusiness(memberships[0]!.business.id); nav('/today', { replace: true }); }
  }, [user, memberships, selectBusiness, nav]);
  if (memberships.length <= 1) return null;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold">어느 업체로 들어갈까요?</h1>
      {memberships.map((m) => (
        <button key={m.business.id} type="button" onClick={() => { selectBusiness(m.business.id); nav('/today'); }} className="card row text-left">
          <div><div className="text-lg font-bold">{m.business.name}</div><div className="text-sm text-neutral-600">{ROLE_LABEL[m.role]} · {m.business.status}</div></div><span aria-hidden>›</span>
        </button>
      ))}
      <Button variant="ghost" size="md" onClick={() => nav('/onboarding')}>새 업체 등록</Button>
      <Button variant="secondary" size="md" onClick={() => logout().then(() => nav('/login'))}>로그아웃</Button>
    </main>
  );
}
