export { won, kstDate, kstTime, kstDateTime } from '@multtae/ui';
export function formatPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`;
}
export const localPhone = (e164: string) => formatPhone(e164.replace(/^\+82/, '0'));
export function ymKst(d = new Date()) { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(d); }
export function addMonths(ym: string, n: number) { const [y, m] = ym.split('-').map(Number); const t = new Date(Date.UTC(y!, m! - 1 + n, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; }
export function dateLabel(ymd: string) { return new Date(`${ymd}T00:00:00+09:00`).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' }); }
export function ruleLabel(r: { days_before: number; refund_pct: number }) { return `${r.days_before === 0 ? '출항 당일' : `${r.days_before}일 전까지`} ${r.refund_pct}% 환불`; }
