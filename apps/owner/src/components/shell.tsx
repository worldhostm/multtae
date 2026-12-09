import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { OfflineBanner } from '@multtae/ui';
import { useAuth } from '../context/auth';
import { useBusinessRealtime } from '../lib/socket';

export function useDesktop() {
  const [d, setD] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const h = (e: MediaQueryListEvent) => setD(e.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return d;
}

const MOBILE_TABS = [
  { to: '/today', label: '오늘', icon: 'M4 5h16v14H4z M4 9h16' },
  { to: '/bookings', label: '예약', icon: 'M5 4h14v16H5z M8 9h8 M8 13h8' },
  { to: '/calendar', label: '달력', icon: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4' },
  { to: '/customers', label: '고객', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0' },
  { to: '/more', label: '더보기', icon: 'M4 7h16 M4 12h16 M4 17h16' },
];
const DESKTOP_MENU = [
  { to: '/today', label: '대시보드' }, { to: '/bookings', label: '예약' }, { to: '/calendar', label: '달력' }, { to: '/products', label: '상품' },
  { to: '/customers', label: '고객' }, { to: '/settlements', label: '정산' }, { to: '/settings', label: '설정' },
];

function Icon({ d }: { d: string }) {
  return <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

export function AppShell() {
  const desktop = useDesktop();
  const { business, businessId, user, selectBusiness } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  useBusinessRealtime(businessId);
  const fab = ['/today', '/bookings', '/calendar'].includes(loc.pathname);

  if (desktop) {
    return (
      <div className="flex min-h-screen">
        <aside className="w-60 shrink-0 border-r border-neutral-200 bg-white p-4">
          <div className="mb-6 text-lg font-extrabold text-brand-primary">물때예약</div>
          <nav className="space-y-1">
            {DESKTOP_MENU.map((m) => (
              <NavLink key={m.to} to={m.to} className={({ isActive }) => `block rounded-md px-3 py-2 text-base font-semibold ${isActive ? 'bg-brand-primary text-brand-on-primary' : 'hover:bg-neutral-50'}`}>{m.label}</NavLink>
            ))}
          </nav>
        </aside>
        <div className="flex-1">
          <header className="row border-b border-neutral-200 bg-white px-6 py-3">
            <div className="flex items-center gap-3">
              <strong className="text-lg">{business?.name ?? '업체 미선택'}</strong>
              {(user?.memberships?.length ?? 0) > 1 && (
                <select aria-label="업체 전환" className="!w-auto" value={businessId ?? ''} onChange={(e) => selectBusiness(e.target.value)}>
                  {user!.memberships!.map((m) => <option key={m.business.id} value={m.business.id}>{m.business.name}</option>)}
                </select>
              )}
            </div>
            <button type="button" onClick={() => nav('/quick-booking')} className="min-h-touch rounded-md bg-brand-primary px-4 font-bold text-brand-on-primary">전화 예약</button>
          </header>
          <OfflineBanner />
          <main className="mx-auto max-w-6xl p-6"><Outlet /></main>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-screen pb-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))]">
      <OfflineBanner />
      <main className="mx-auto max-w-3xl p-4"><Outlet /></main>
      {fab && (
        <button type="button" onClick={() => nav('/quick-booking')} aria-label="전화 예약 기록" className="no-print fixed right-4 z-30 h-cta rounded-full bg-brand-primary px-5 text-lg font-bold text-brand-on-primary shadow-card" style={{ bottom: 'calc(var(--spacing-tabbar) + 16px)' }}>📞 전화 예약</button>
      )}
      <nav aria-label="주 메뉴" className="no-print fixed inset-x-0 bottom-0 z-30 grid h-tabbar grid-cols-5 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {MOBILE_TABS.map((t) => (
          <NavLink key={t.to} to={t.to} className={({ isActive }) => `flex flex-col items-center justify-center gap-0.5 text-xs font-semibold ${isActive ? 'text-brand-primary' : 'text-neutral-600'}`}>
            <Icon d={t.icon} /><span>{t.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, businessId } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    if (loading) return;
    if (!user) nav(`/login?returnTo=${encodeURIComponent(loc.pathname)}`, { replace: true });
    else if (!businessId && loc.pathname !== '/onboarding' && loc.pathname !== '/select-business') nav('/select-business', { replace: true });
  }, [user, loading, businessId, nav, loc.pathname]);
  if (loading) return <div className="p-8 text-center text-neutral-600">불러오는 중…</div>;
  if (!user) return null;
  return <>{children}</>;
}
