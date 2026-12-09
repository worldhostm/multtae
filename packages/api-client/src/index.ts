import type { ApiError } from '@multtae/shared';

export class ApiClientError extends Error {
  constructor(readonly status: number, readonly body: ApiError) {
    super(body?.message ?? `HTTP ${status}`);
  }
  get code() { return this.body?.code; }
  get details() { return this.body?.details; }
  get retryable() { return !!this.body?.retryable || this.status >= 500; }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** access 토큰 공급자 (메모리 보관, 11.1) */
  getToken?: () => string | null | undefined;
  /** 401 시 refresh 시도 → 새 토큰 반환 */
  onUnauthorized?: () => Promise<string | null>;
  /** 사장님 앱: 선택한 업체 */
  getBusinessId?: () => string | null | undefined;
  fetchImpl?: typeof fetch;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** 쿠키(refresh) 전송 */
  credentials?: RequestCredentials;
}

export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createApiClient(opts: ApiClientOptions) {
  const f = opts.fetchImpl ?? fetch;
  async function request<T>(path: string, o: RequestOptions = {}, retried = false): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', ...(o.headers ?? {}) };
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = opts.getToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
    const biz = opts.getBusinessId?.();
    if (biz) headers['X-Business-Id'] = biz;
    if (o.idempotencyKey) headers['Idempotency-Key'] = o.idempotencyKey;
    const res = await f(`${opts.baseUrl}${path}`, { method: o.method ?? 'GET', headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined, signal: o.signal, credentials: o.credentials ?? 'include' });
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const json = text ? safeJson(text) : null;
    if (res.ok) return json as T;
    if (res.status === 401 && !retried && opts.onUnauthorized) {
      const t = await opts.onUnauthorized();
      if (t) return request<T>(path, o, true);
    }
    throw new ApiClientError(res.status, (json as ApiError) ?? { code: `HTTP_${res.status}`, message: res.statusText });
  }
  return {
    request,
    get: <T>(path: string, o?: Omit<RequestOptions, 'method' | 'body'>) => request<T>(path, { ...o, method: 'GET' }),
    post: <T>(path: string, body?: unknown, o?: Omit<RequestOptions, 'method' | 'body'>) => request<T>(path, { ...o, method: 'POST', body }),
    patch: <T>(path: string, body?: unknown, o?: Omit<RequestOptions, 'method' | 'body'>) => request<T>(path, { ...o, method: 'PATCH', body }),
    del: <T>(path: string, o?: Omit<RequestOptions, 'method' | 'body'>) => request<T>(path, { ...o, method: 'DELETE' }),
  };
}
export type ApiClient = ReturnType<typeof createApiClient>;

function safeJson(t: string) {
  try { return JSON.parse(t); } catch { return { code: 'BAD_JSON', message: t.slice(0, 200) }; }
}

/** 서버 응답 타입 (API bookingView 기준) */
export interface BookingView {
  id: string; bookingNo: string; businessId: string; scheduleId: string; status: string; source: string; guestName: string | null; guestPhone: string; partySize: number;
  holdExpiresAt: string | null; approvalExpiresAt: string | null; version: number; confirmMode: 'INSTANT' | 'APPROVAL'; paymentMethod: string;
  amounts: { pricePerPerson: number; total: number; deposit: number; paid: number; refunded: number; onsite: number; paidOnsite: number };
  policy: { version: number; rules: { days_before: number; refund_pct: number }[] };
  requestNote: string | null; cancel: { reason: string; note: string | null; at: string } | null; confirmedAt: string | null; createdAt: string;
  business?: { id: string; name: string; slug: string; phone: string; meetingPoint: { name?: string; note?: string } | null };
  schedule?: { id: string; date: string; departAt: string; returnAt: string; status: string; productName?: string; species?: string[] };
  passengers?: { id: string; name: string; phone: string | null; isLeader: boolean; boardedAt: string | null; version: number }[];
  payments?: { id: string; orderId: string; status: string; amount: number; method: string | null; approvedAt: string | null }[];
  refunds?: { id: string; amount: number; status: string; reason: string; completedAt: string | null }[];
  events?: { from: string | null; to: string; actorType: string; reason: string | null; at: string }[];
  bookingToken?: string; bookingTokenExpiresAt?: string;
}
