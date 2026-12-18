// Injectable clock; calendar facts are local dates in Asia/Kuala_Lumpur (03 §5).
// Relative imports only: lib/schedule (worker bundle) may import this.
export const TIME_ZONE = 'Asia/Kuala_Lumpur';

export interface Clock { now(): Date }

export const systemClock: Clock = { now: () => new Date() };

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** `YYYY-MM-DD` of `at` in Asia/Kuala_Lumpur. */
export function localDate(at: Date): string {
  return dateFmt.format(at);
}

/** `HH:mm` of `at` in Asia/Kuala_Lumpur. */
export function localTime(at: Date): string {
  return timeFmt.format(at);
}

// Civil-date arithmetic on day numbers, never on local midnights as instants (03 §5).

/** Day number of a `YYYY-MM-DD` civil date, or NaN if it is not a real date. */
export function dayNumber(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return NaN;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(ms).toISOString().slice(0, 10) === date ? ms / 86_400_000 : NaN; // rejects 2023-02-29
}

export function fromDayNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

/** ISO weekday 1 (Mon) … 7 (Sun) of a day number. */
export function isoWeekday(n: number): number {
  return ((n + 3) % 7 + 7) % 7 + 1; // day 0 = 1970-01-01, a Thursday
}
