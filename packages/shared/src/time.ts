export const APP_TZ = 'Asia/Seoul';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Date → KST 달력 날짜 'YYYY-MM-DD' */
export function toKstDateString(d: Date): string {
  return fmt.format(d); // en-CA gives YYYY-MM-DD
}

/** 'YYYY-MM-DD' → 그 날의 UTC epoch day (달력 차이 계산용) */
export function dateStringToEpochDay(s: string): number {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** KST 달력 날짜 기준 (later - earlier) 일수. 같은 날 = 0 */
export function kstCalendarDaysBetween(earlier: Date, later: Date): number {
  return dateStringToEpochDay(toKstDateString(later)) - dateStringToEpochDay(toKstDateString(earlier));
}

/** 'YYYY-MM-DD' + 'HH:MM' (KST) → Date */
export function kstDateTime(date: string, time: string): Date {
  // 한국은 DST가 없으므로 고정 +09:00
  return new Date(`${date}T${time.length === 5 ? time + ':00' : time}+09:00`);
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

export function isValidDateString(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
