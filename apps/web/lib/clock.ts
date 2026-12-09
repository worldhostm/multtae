'use client';
import { useEffect, useState } from 'react';
import { API_ORIGIN } from './api';

/** 서버 Date 헤더 기준 시계 보정 (6.2: 카운트다운은 서버 시각 기준) */
let skewMs = 0; let inited = false;
export async function initServerClock() {
  if (inited) return; inited = true;
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/public/home`, { cache: 'no-store' });
    const d = res.headers.get('date');
    if (d) skewMs = new Date(d).getTime() - Date.now();
  } catch { skewMs = 0; }
}
export const serverNow = () => Date.now() + skewMs;

/** 남은 시간(ms). 만료 시 0. 1초마다 갱신 */
export function useCountdown(expiresAt: string | null | undefined) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!expiresAt) { setLeft(null); return; }
    void initServerClock();
    const end = new Date(expiresAt).getTime();
    const tick = () => setLeft(Math.max(0, end - serverNow()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return left;
}
export const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
