'use client';
import { useEffect, useState, type ReactNode } from 'react';

/** 4.1 상태 처리 공통 컴포넌트 */
export function Skeleton({ className = '', delayMs = 300 }: { className?: string; delayMs?: number }) {
  const [show, setShow] = useState(delayMs === 0);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), delayMs);
    return () => clearTimeout(t);
  }, [delayMs]);
  if (!show) return null;
  return <div aria-hidden className={`animate-pulse rounded-md bg-neutral-100 ${className}`} />;
}

export function EmptyState({ reason, action, icon }: { reason: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-neutral-200 p-8 text-center">
      {icon ?? <span aria-hidden className="text-3xl">🎣</span>}
      <p className="text-neutral-600">{reason}</p>
      {action}
    </div>
  );
}

export function OfflineBanner() {
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (!offline) return null;
  return <div role="alert" className="bg-status-few-left-bg text-status-few-left px-4 py-2 text-center text-sm font-medium">연결이 불안정해요 · 다시 연결되면 자동으로 이어집니다</div>;
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-status-closing-bg px-4 py-3 text-status-closing">
      <span>{message}</span>
      {onRetry && <button type="button" onClick={onRetry} className="min-h-touch rounded-md px-3 font-semibold underline">다시 시도</button>}
    </div>
  );
}
