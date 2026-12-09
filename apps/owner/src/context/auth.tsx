import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, API_URL, refreshSession, tokenStore, type Me } from '../lib/api';

export type Role = 'OWNER' | 'MANAGER' | 'STAFF';
interface AuthState {
  user: Me | null;
  loading: boolean;
  businessId: string | null;
  role: Role | null;
  business: { id: string; name: string; slug: string; status: string } | null;
  setSession: (accessToken: string) => Promise<void>;
  selectBusiness: (id: string | null) => void;
  logout: () => Promise<void>;
  reloadMe: () => Promise<void>;
}
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [businessId, setBusinessId] = useState<string | null>(tokenStore.getBusinessId());

  const reloadMe = useCallback(async () => {
    const me = await api.get<Me>('/me');
    setUser(me);
    document.documentElement.dataset.fontScale = String(me.fontScale ?? 1);
  }, []);

  const setSession = useCallback(async (accessToken: string) => {
    tokenStore.set(accessToken);
    await reloadMe();
  }, [reloadMe]);

  useEffect(() => {
    (async () => {
      const r = await refreshSession();
      if (r?.accessToken) { try { await reloadMe(); } catch { setUser(null); } }
      setLoading(false);
    })();
  }, [reloadMe]);

  const selectBusiness = useCallback((id: string | null) => { tokenStore.setBusinessId(id); setBusinessId(id); }, []);
  const logout = useCallback(async () => {
    try { await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' }); } catch { /* ignore */ }
    tokenStore.set(null); setUser(null); selectBusiness(null);
  }, [selectBusiness]);

  const membership = useMemo(() => user?.memberships?.find((m) => m.business.id === businessId) ?? null, [user, businessId]);
  const value = useMemo<AuthState>(() => ({ user, loading, businessId, role: membership?.role ?? null, business: membership?.business ?? null, setSession, selectBusiness, logout, reloadMe }), [user, loading, businessId, membership, setSession, selectBusiness, logout, reloadMe]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}
export const ROLE_RANK: Record<Role, number> = { STAFF: 1, MANAGER: 2, OWNER: 3 };
export function useCan(min: Role) {
  const { role } = useAuth();
  return !!role && ROLE_RANK[role] >= ROLE_RANK[min];
}
