'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OfflineBanner } from '@multtae/ui';
import { API_URL, refreshSession, session, type Me } from '../lib/api';

interface AuthState { user: Me | null; ready: boolean; setSession: (accessToken: string, user: Me) => void; logout: () => Promise<void> }
const AuthCtx = createContext<AuthState | null>(null);

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000, refetchOnWindowFocus: true } } }));
  const [user, setUser] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { refreshSession().then((r) => { if (r) setUser(r.user); }).finally(() => setReady(true)); }, []);
  const setSession = useCallback((t: string, u: Me) => { session.setAccess(t); setUser(u); }, []);
  const logout = useCallback(async () => {
    try { await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' }); } catch { /* ignore */ }
    session.setAccess(null); setUser(null); qc.clear();
  }, [qc]);
  const value = useMemo(() => ({ user, ready, setSession, logout }), [user, ready, setSession, logout]);
  return <QueryClientProvider client={qc}><AuthCtx.Provider value={value}><OfflineBanner />{children}</AuthCtx.Provider></QueryClientProvider>;
}
export function useAuth() { const c = useContext(AuthCtx); if (!c) throw new Error('AuthProvider missing'); return c; }
