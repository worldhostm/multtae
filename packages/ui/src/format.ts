export const won = (n: number | null | undefined) => `${Number(n ?? 0).toLocaleString('ko-KR')}원`;
export const kstTime = (iso: string | Date) => new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
export const kstDate = (iso: string | Date, opts: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', weekday: 'short' }) => new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', ...opts });
export const kstDateTime = (iso: string | Date) => `${kstDate(iso, { month: 'numeric', day: 'numeric' })} ${kstTime(iso)}`;
