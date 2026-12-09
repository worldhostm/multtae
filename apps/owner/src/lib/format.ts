export { won, kstDate, kstTime, kstDateTime } from '@multtae/ui';
export const PAYMENT_METHOD_LABEL: Record<string, string> = { PG: '온라인 결제', ONSITE: '현장 결제', TRANSFER: '계좌 입금', LINK: '결제 링크' };
export const SOURCE_LABEL: Record<string, string> = { WEB: '웹', APP: '앱', PHONE: '전화' };
export const ROLE_LABEL: Record<string, string> = { OWNER: '소유자', MANAGER: '관리자', STAFF: '직원' };
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
export function formatPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
}
export function maskPhone(p: string) {
  const d = p.replace('+82', '0');
  return d.length > 7 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d;
}
export function ymKst(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
}
export function ymdKst(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function addMonths(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
export function dateLabel(ymd: string) {
  const d = new Date(`${ymd}T00:00:00+09:00`);
  return `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}(${WEEKDAYS[d.getUTCDay() === 6 ? 0 : (d.getUTCDay() + 1) % 7]})`;
}
