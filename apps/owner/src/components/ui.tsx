import { useEffect, useRef, type ReactNode } from 'react';
import { Button, ErrorNotice, Skeleton } from '@multtae/ui';
import { errMsg } from '../lib/errors';

export function PageHeader({ title, back, right }: { title: string; back?: () => void; right?: ReactNode }) {
  return (
    <header className="row mb-4 no-print">
      <div className="flex items-center gap-2">
        {back && <button type="button" onClick={back} aria-label="뒤로" className="min-h-touch min-w-touch rounded-md text-2xl">‹</button>}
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

/** 2차 확인 다이얼로그 (14.3 기본: Radix 대신 native dialog) */
export function ConfirmDialog({ open, title, body, confirmLabel, danger, loading, onConfirm, onClose }: { open: boolean; title: string; body?: ReactNode; confirmLabel: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal(); else if (!open && d.open) d.close();
  }, [open]);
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

export function Sheet({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 lg:items-center" onClick={onClose}>
      <div role="dialog" aria-modal aria-label={title} className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-lg bg-white p-5 lg:rounded-lg" onClick={(e) => e.stopPropagation()}>
        <div className="row mb-3"><h2 className="text-lg font-bold">{title}</h2><button type="button" onClick={onClose} aria-label="닫기" className="min-h-touch min-w-touch text-xl">×</button></div>
        {children}
      </div>
    </div>
  );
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

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="space-y-1"><label>{label}</label>{children}{hint && <p className="text-xs text-neutral-600">{hint}</p>}</div>;
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className={`min-h-touch rounded-md border px-2 text-base font-semibold ${value === o.value ? 'border-brand-primary bg-brand-primary text-brand-on-primary' : 'border-neutral-200 bg-white'}`}>{o.label}</button>
      ))}
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'warn' | 'ok' }) {
  return <div className={`rounded-md p-3 ${tone === 'warn' ? 'bg-status-few-left-bg' : tone === 'ok' ? 'bg-status-available-bg' : 'bg-neutral-50'}`}><div className="text-xs text-neutral-600">{label}</div><div className="text-lg font-bold">{value}</div></div>;
}
