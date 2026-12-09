'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, ErrorNotice, Skeleton } from '@multtae/ui';
import { api } from '../../lib/api';
import { errMsg } from '../../lib/errors';
import { formatPhone } from '../../lib/format';

export function PageHeader({ title, back, right }: { title: string; back?: string; right?: ReactNode }) {
  return (
    <header className="row mb-4 pt-4">
      <div className="flex items-center gap-2">
        {back && <Link href={back} aria-label="뒤로" className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-md text-2xl">‹</Link>}
        <h1 className="text-xl font-bold">{title}</h1>
      </div>
      {right}
    </header>
  );
}
export function Loading({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-3" aria-busy>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
}
export function QueryError({ error, retry }: { error: unknown; retry?: () => void }) {
  return <ErrorNotice message={errMsg(error)} onRetry={retry} />;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="space-y-1"><label>{label}</label>{children}{hint && <p className="text-xs text-neutral-600">{hint}</p>}</div>;
}
export function Stepper({ value, min = 1, max, onChange, label }: { value: number; min?: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="row">
      <span className="text-base font-semibold">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="줄이기" className="size-touch rounded-md bg-neutral-100 text-2xl font-bold disabled:text-neutral-400" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
        <span className="w-10 text-center text-xl font-bold" aria-live="polite">{value}</span>
        <button type="button" aria-label="늘리기" className="size-touch rounded-md bg-neutral-100 text-2xl font-bold disabled:text-neutral-400" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </div>
  );
}
export function Sheet({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal aria-label={title} className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-lg bg-white p-5 sm:rounded-lg" onClick={(e) => e.stopPropagation()}>
        <div className="row mb-3"><h2 className="text-lg font-bold">{title}</h2><button type="button" onClick={onClose} aria-label="닫기" className="min-h-touch min-w-touch text-xl">×</button></div>
        {children}
      </div>
    </div>
  );
}
export function ConfirmDialog({ open, title, body, confirmLabel, danger, loading, onConfirm, onClose }: { open: boolean; title: string; body?: ReactNode; confirmLabel: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); else if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[calc(100vw-32px)] max-w-md rounded-lg p-0 backdrop:bg-black/40">
      <div className="space-y-4 p-5">
        <h2 className="text-xl font-bold">{title}</h2>
        {body && <div className="text-base text-neutral-600">{body}</div>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose} disabled={loading}>돌아가기</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}
export function PolicyTable({ rules }: { rules: { days_before: number; refund_pct: number }[] | undefined }) {
  if (!rules?.length) return null;
  return (
    <table className="w-full text-sm"><caption className="mb-1 text-left text-sm font-semibold text-neutral-600">환불 규정 (예약 당시 기준으로 고정)</caption>
      <tbody>{[...rules].sort((a, b) => b.days_before - a.days_before).map((r, i) => <tr key={i} className="border-t border-neutral-100"><td className="py-1.5">{r.days_before === 0 ? '출항 당일' : `출항 ${r.days_before}일 전까지`}</td><td className="py-1.5 text-right font-semibold">{r.refund_pct}% 환불</td></tr>)}</tbody>
    </table>
  );
}

type OtpPurpose = 'SIGNUP' | 'GUEST_BOOKING' | 'LOOKUP';
/** 휴대폰 OTP 공용 폼 (11.1). extra: LOOKUP 시 예약번호, SIGNUP 시 이름 */
export function PhoneOtpForm({ purpose, extra, submitLabel, onVerified, initialPhone = '' }: { purpose: OtpPurpose; extra?: (phone: string) => Record<string, unknown>; submitLabel?: string; onVerified: (result: Record<string, unknown>, phone: string) => void | Promise<void>; initialPhone?: string }) {
  const [phone, setPhone] = useState(initialPhone);
  const [challenge, setChallenge] = useState<{ challengeId: string; resendAfterSec: number } | null>(null);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const request = async () => {
    setBusy(true); setError(null);
    try { const r = await api.post<{ challengeId: string; resendAfterSec: number }>('/auth/phone/request', { phone, purpose }); setChallenge(r); setWait(r.resendAfterSec); setCode(''); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const verify = async () => {
    if (!challenge) return;
    setBusy(true); setError(null);
    try { const r = await api.post<Record<string, unknown>>('/auth/phone/verify', { challengeId: challenge.challengeId, code, ...(extra?.(phone) ?? {}) }); await onVerified(r, phone); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (challenge) void verify(); else void request(); }}>
      <Field label="휴대폰 번호"><div className="flex gap-2"><input type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="010-1234-5678" required disabled={!!challenge} />{challenge && <Button type="button" size="md" variant="secondary" className="!w-auto shrink-0" onClick={() => { setChallenge(null); setCode(''); }}>변경</Button>}</div></Field>
      {challenge && (
        <Field label="인증번호 6자리" hint={wait > 0 ? `${wait}초 후 다시 받을 수 있어요` : undefined}>
          <div className="flex gap-2"><input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus /><Button type="button" size="md" variant="secondary" className="!w-auto shrink-0" disabled={wait > 0 || busy} onClick={request}>재전송</Button></div>
        </Field>
      )}
      {error && <p role="alert" className="text-status-closing">{error}</p>}
      <Button type="submit" loading={busy} disabled={challenge ? code.length !== 6 : phone.replace(/\D/g, '').length < 10}>{challenge ? (submitLabel ?? '인증하기') : '인증번호 받기'}</Button>
    </form>
  );
}
