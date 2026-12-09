import { createApiClient } from '@multtae/api-client';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
export const API_ORIGIN = API_URL.replace(/\/api\/v1\/?$/, '');

/**
 * 토큰 보관 (11.1)
 * - 회원 access 토큰: 메모리만. 새로고침 시 refresh 쿠키로 재발급
 * - 게스트 세션(10분)·예약 한정 토큰(15분): 결제 리다이렉트/새로고침을 넘겨야 하므로 sessionStorage (탭 닫으면 소멸)
 */
const mem = { access: null as string | null, refreshing: null as Promise<string | null> | null };
const ss = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* private mode */ } },
};
export const session = {
  getAccess: () => mem.access,
  setAccess: (t: string | null) => { mem.access = t; },
  getGuest: () => ss.get('mt.guest'),
  setGuest: (t: string | null) => ss.set('mt.guest', t),
  getBookingToken: (id: string) => ss.get(`mt.booking.${id}`),
  setBookingToken: (id: string, t: string | null) => ss.set(`mt.booking.${id}`, t),
  /** 예약 1건에 접근할 때 쓸 토큰: 회원 > 예약 한정 > 게스트 */
  tokenFor: (bookingId?: string) => mem.access ?? (bookingId ? ss.get(`mt.booking.${bookingId}`) : null) ?? ss.get('mt.guest'),
};

export async function refreshSession(): Promise<{ accessToken: string; user: Me } | null> {
  if (!mem.refreshing) {
    mem.refreshing = (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
        if (!res.ok) return null;
        const json = (await res.json()) as { accessToken: string; user: Me };
        mem.access = json.accessToken; lastUser = json.user;
        return json.accessToken;
      } catch { return null; } finally { setTimeout(() => { mem.refreshing = null; }, 0); }
    })();
  }
  const t = await mem.refreshing;
  return t && lastUser ? { accessToken: t, user: lastUser } : null;
}
let lastUser: Me | null = null;

export const api = createApiClient({
  baseUrl: API_URL,
  getToken: () => mem.access,
  onUnauthorized: async () => (mem.access ? (await refreshSession())?.accessToken ?? null : null),
});

/** 비회원(게스트·예약 토큰) 요청용 헤더. 회원이면 api 기본 토큰이 우선한다 */
export function authFor(bookingId?: string) {
  const t = session.tokenFor(bookingId);
  return t && !mem.access ? { headers: { Authorization: `Bearer ${t}` } } : {};
}

export interface Me { id: string; name: string | null; phone: string; platformRole: 'USER' | 'ADMIN'; fontScale: number; marketingOptIn: boolean }
