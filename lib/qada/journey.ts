// Tanya "My Journey" planning math. Pure: no clock, no storage, no model. Times are Asia/Kuala_Lumpur, weekdays ISO 1–7.
import { PRAYERS, type PrayerType } from '@/lib/contracts/qada';
import type { ScheduleSlot } from '@/lib/contracts/schedule';
import type { Busy, HistoryExtract } from '@/lib/contracts/journey';

export const SESSION_MIN = 15;        // one qada session; a slot must fit wholly outside busy time + buffer
export const MAX_PER_SESSION = 4;     // shortcut: fixed comfort cap for "does the faster plan fit"; make it a user setting if asked
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

export type Counts = Record<PrayerType, number | null>;
export interface Window { time: string; backup: boolean }
export interface DayPlan { weekday: number; times: string[]; conflicts: { time: string; busy: Busy }[] }

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** 1 year = 52 weeks, 1 month = 4 weeks (editable approximation). null when the user gave no period. */
export function weeksOf(p: HistoryExtract['period']): number | null {
  if (p.years === null && p.months === null && p.weeks === null) return null;
  return (p.years ?? 0) * 52 + (p.months ?? 0) * 4 + (p.weeks ?? 0);
}

/** weeks × per-week misses; a prayer the user did not mention stays unknown (null), never 0. */
export function historyCounts(weeks: number | null, perWeek: Counts): Counts {
  return Object.fromEntries(PRAYERS.map((p) => [p, weeks === null || perWeek[p] === null ? null : weeks * perWeek[p]!])) as Counts;
}

export const knownTotal = (counts: Counts) => PRAYERS.reduce((sum, p) => sum + (counts[p] ?? 0), 0);

/**
 * One day's sessions: each preferred window that is free; a blocked one is reported and replaced by the next free backup.
 * Only user-approved windows are ever used: an empty timetable cell is not availability.
 */
export function planDay(weekday: number, busy: Busy[], windows: Window[], bufferMin: number): DayPlan {
  const today = busy.filter((b) => b.weekday === weekday);
  const clash = (time: string) => today.find((b) => minutes(time) < minutes(b.end) + bufferMin && minutes(time) + SESSION_MIN > minutes(b.start));
  const backups = windows.filter((w) => w.backup && !clash(w.time)).map((w) => w.time);
  const times: string[] = [];
  const conflicts: DayPlan['conflicts'] = [];
  for (const w of windows.filter((x) => !x.backup)) {
    const hit = clash(w.time);
    if (!hit) { times.push(w.time); continue; }
    conflicts.push({ time: w.time, busy: hit });
    const backup = backups.find((b) => !times.includes(b));
    if (backup) times.push(backup);
  }
  return { weekday, times: [...new Set(times)].sort(), conflicts };
}

export const weekPlan = (busy: Busy[], windows: Window[], bufferMin: number) => WEEKDAYS.map((d) => planDay(d, busy, windows, bufferMin));
export const slotsPerWeek = (week: DayPlan[]) => week.reduce((n, d) => n + d.times.length, 0);

/** Whole weeks to finish `total` at `perWeek`; null when nothing is scheduled (no finish date). */
export const weeksToFinish = (total: number, perWeek: number) => perWeek > 0 ? Math.ceil(total / perWeek) : null;
/** "Finish in N weeks" → prayers needed each week, rounded up. */
export const perWeekForGoal = (total: number, weeks: number) => Math.ceil(total / weeks);

/** Can a goal fit the reviewed slots at up to MAX_PER_SESSION each? If not: the shortfall and the earliest realistic finish. */
export function goalFit(total: number, goalWeeks: number, slots: number) {
  const needed = perWeekForGoal(total, goalWeeks);
  const capacity = slots * MAX_PER_SESSION;
  return needed <= capacity
    ? { fits: true as const, perWeek: needed, perSession: Math.ceil(needed / slots) }
    : { fits: false as const, perWeek: needed, shortfall: needed - capacity, earliestWeeks: weeksToFinish(total, capacity) };
}

export const unclearBlocks = (unclearCells: string[]) => unclearCells.length > 0;

/** Chosen days → one fixed-time ScheduleSlot per distinct time (fixed: windows are clock times the user picked). */
export function toScheduleSlots(week: DayPlan[], perSession: number): ScheduleSlot[] {
  const byTime = new Map<string, number[]>();
  for (const day of week) for (const time of day.times) byTime.set(time, [...(byTime.get(time) ?? []), day.weekday]);
  return [...byTime].sort(([a], [b]) => a.localeCompare(b)).slice(0, 10).map(([time, weekdays]) =>
    ({ slotId: `journey-${time.replace(':', '')}`, kind: 'fixed', fixedTime: time, weekdays, prayersPerSlot: perSession, active: true }));
}
