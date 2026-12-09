import { Link, useNavigate } from 'react-router';
import { Button } from '@multtae/ui';
import { useAuth, useCan } from '../context/auth';
import { ROLE_LABEL } from '../lib/format';

export default function MorePage() {
  const { business, role, user, logout, selectBusiness } = useAuth();
  const nav = useNavigate();
  const manager = useCan('MANAGER');
  const items = [
    manager && { to: '/products', label: '상품·일정' },
    { to: '/notifications', label: '알림' },
    { to: '/settings', label: '설정' },
    { to: '/settlements', label: '정산 (2단계)' },
    { to: '/posts/new', label: '조황·공지 (2단계)' },
  ].filter(Boolean) as { to: string; label: string }[];
  return (
    <div className="space-y-4">
      <div className="card"><div className="text-lg font-bold">{business?.name}</div><div className="text-sm text-neutral-600">{user?.name} · {role ? ROLE_LABEL[role] : ''}</div></div>
      <div className="card divide-y divide-neutral-100 p-0">
        {items.map((i) => <Link key={i.to} to={i.to} className="row min-h-touch px-4 py-3 text-base font-semibold"><span>{i.label}</span><span aria-hidden>›</span></Link>)}
      </div>
      {(user?.memberships?.length ?? 0) > 1 && <Button variant="secondary" size="md" onClick={() => { selectBusiness(null); nav('/select-business'); }}>업체 전환</Button>}
      <Button variant="ghost" size="md" onClick={() => logout().then(() => nav('/login'))}>로그아웃</Button>
    </div>
  );
}
