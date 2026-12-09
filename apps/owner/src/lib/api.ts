import { createApiClient } from '@multtae/api-client';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
export const API_ORIGIN = API_URL.replace(/\/api\/v1\/?$/, '');

/** access 토큰은 메모리에만 둔다 (11.1). 선택 업체는 localStorage */
const store = {
  token: null as string | null,
  businessId: (typeof localStorage !== 'undefined' && localStorage.getItem('mt.businessId')) || null,
  refreshing: null as Promise<string | null> | null,
};
export const tokenStore = {
  get: () => store.token,
  set: (t: string | null) => { store.token = t; },
  getBusinessId: () => store.businessId,
  setBusinessId: (id: string | null) => {
    store.businessId = id;
    if (id) localStorage.setItem('mt.businessId', id); else localStorage.removeItem('mt.businessId');
  },
};

export async function refreshSession(): Promise<{ accessToken: string; user: Me } | null> {
  if (store.refreshing) { const t = await store.refreshing; return t ? { accessToken: t, user: null as any } : null; }
  store.refreshing = (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { Origin: location.origin } });
      if (!res.ok) return null;
      const json = (await res.json()) as { accessToken: string; user: Me };
      store.token = json.accessToken;
      lastUser = json.user;
      return json.accessToken;
    } catch { return null; } finally { setTimeout(() => { store.refreshing = null; }, 0); }
  })();
  const t = await store.refreshing;
  return t ? { accessToken: t, user: lastUser! } : null;
}
let lastUser: Me | null = null;

export const api = createApiClient({
  baseUrl: API_URL,
  getToken: tokenStore.get,
  getBusinessId: tokenStore.getBusinessId,
  onUnauthorized: async () => (await refreshSession())?.accessToken ?? null,
});

export interface Me {
  id: string; name: string | null; phone: string; platformRole: 'USER' | 'ADMIN'; fontScale: number; marketingOptIn: boolean;
  memberships?: { role: 'OWNER' | 'MANAGER' | 'STAFF'; business: { id: string; name: string; slug: string; status: string } }[];
}
