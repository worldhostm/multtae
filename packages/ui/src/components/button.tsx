import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const V: Record<Variant, string> = {
  primary: 'bg-brand-primary text-brand-on-primary hover:bg-brand-primary-pressed active:bg-brand-primary-pressed disabled:bg-neutral-200 disabled:text-neutral-400',
  secondary: 'bg-neutral-100 text-neutral-900 hover:bg-neutral-200 disabled:text-neutral-400',
  danger: 'bg-status-closing text-white hover:brightness-95 disabled:bg-neutral-200 disabled:text-neutral-400',
  ghost: 'bg-transparent text-brand-primary hover:bg-neutral-50',
};

/** CTA 높이 56px, 터치 최소 48px. 금액은 버튼 문구에 넣는다 (14.4) */
export function Button({ variant = 'primary', size = 'cta', loading, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'cta' | 'md' | 'sm'; loading?: boolean; children: ReactNode }) {
  const h = size === 'cta' ? 'h-cta text-lg' : size === 'md' ? 'min-h-touch text-base' : 'min-h-10 text-sm';
  return (
    <button {...rest} disabled={rest.disabled || loading} aria-busy={loading || undefined} className={`inline-flex w-full items-center justify-center gap-2 rounded-md px-4 font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary ${h} ${V[variant]} ${className}`}>
      {loading && <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}
