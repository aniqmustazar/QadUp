// QAD-05, QAD-06, NAV-01: pure derived values (03 §3.1 "derived, never stored"). Clock is passed in.
import { PRAYERS, type Forecast, type NextPrayer, type PrayerTarget, type PrayerType, type QadaPlanSummary, type TodayState } from '@/lib/contracts/qada';
import type { ScheduleSlot, TimetableSnapshot } from '@/lib/contracts/schedule';
import type { QadaPlanRecord } from '@/lib/db/schema';
import { dayNumber, fromDayNumber, isoWeekday, localDate, localTime } from '@/lib/clock';
import { nextReminder, resolveSlot } from '@/lib/schedule';

export type Counts = Record<PrayerType, number>;
const UNKNOWN: PrayerTarget = { status: 'unknown', value: null, basis: 'unknown' };
export const ALL_UNKNOWN = Object.fromEntries(PRAYERS.map((p) => [p, UNKNOWN])) as Record<PrayerType, PrayerTarget>;
const FORECAST_MAX_DAYS = 5 * 366; // beyond ~5 years show pace, not a date (ADR-20, Proposed)

/** `max(target − active, 0)` per confirmed type; `null` for unknown. */
export function remaining(targets: Record<PrayerType, PrayerTarget>, counts: Counts): Record<PrayerType, number | null> {
  return Object.fromEntries(PRAYERS.map((p) => {
    const t = targets[p];
    return [p, t.status === 'confirmed' ? Math.max(t.value - counts[p], 0) : null];
  })) as Record<PrayerType, number | null>;
}

/** At least one confirmed type and none of them has anything left (NAV-01 targetReached, ADR-15 reminders off). */
export function targetReached(targets: Record<PrayerType, PrayerTarget>, counts: Counts): boolean {
  const rem = Object.values(remaining(targets, counts));
  return rem.some((r) => r !== null) && rem.every((r) => (r ?? 0) === 0);
}

/** ADR-20: walk local days over active non-prep slots; date while coverage holds, else pace, else none. */
export function forecast(
  targets: Record<PrayerType, PrayerTarget>, counts: Counts,
  schedule: { slots: ScheduleSlot[]; paused: boolean }, timetable: TimetableSnapshot | null, now: Date,
): Forecast {
  const rem = remaining(targets, counts);
  const confirmed = PRAYERS.filter((p) => rem[p] !== null);
  if (!confirmed.length) return { kind: 'none' };
  const scope = confirmed.length === PRAYERS.length ? 'all' : 'confirmedPortion';
  const left = confirmed.reduce((n, p) => n + rem[p]!, 0);
  const today = dayNumber(localDate(now));
  if (left === 0) return { kind: 'date', finishDate: fromDayNumber(today), scope };

  const slots = schedule.slots.filter((s) => s.active && s.kind !== 'prep' && s.weekdays.length && s.prayersPerSlot > 0);
  // shortcut: plan `paused` is a plain flag, so a pause hides the forecast entirely; use pausedUntil once the plan stores it.
  if (!slots.length || schedule.paused) return { kind: 'none' };

  const nowTime = localTime(now);
  let done = 0, scheduledDays = 0;
  for (let n = today; n < today + FORECAST_MAX_DAYS; n++) {
    const date = fromDayNumber(n);
    let cap = 0;
    let suspended = false;
    for (const s of slots) {
      if (!s.weekdays.includes(isoWeekday(n))) continue;
      const r = resolveSlot(s, date, timetable);
      if (r.suspended) { suspended = true; break; }
      if (n === today && r.localTime <= nowTime) continue; // today counts only for slots still ahead
      cap += s.prayersPerSlot;
    }
    if (suspended) break; // coverage ended before the finish: fall back to pace
    if (cap) scheduledDays++;
    done += cap;
    if (done >= left) return { kind: 'date', finishDate: date, scope };
  }

  const perWeek = [1, 2, 3, 4, 5, 6, 7].map((d) => slots.filter((s) => s.weekdays.includes(d)).reduce((n, s) => n + s.prayersPerSlot, 0));
  const daysWithSlots = perWeek.filter(Boolean).length;
  const avg = perWeek.reduce((a, b) => a + b, 0) / daysWithSlots;
  return { kind: 'pace', scheduledDays: Math.ceil(left / avg), scope };
}

/** QAD-05 cycle: override wins; else first pending confirmed type after the last logged one, in Subuh→Isyak order. */
export function nextPrayer(targets: Record<PrayerType, PrayerTarget>, counts: Counts, lastLogged: PrayerType | null, override: PrayerType | null): NextPrayer {
  if (override) return { prayer: override };
  const rem = remaining(targets, counts);
  const start = lastLogged ? PRAYERS.indexOf(lastLogged) + 1 : 0;
  for (let k = 0; k < PRAYERS.length; k++) {
    const p = PRAYERS[(start + k) % PRAYERS.length];
    if ((rem[p] ?? 0) > 0) return { prayer: p };
  }
  return { chooseRequired: true }; // only unknown targets left (or none): the user picks
}

export function planSummary(plan: QadaPlanRecord | undefined, counts: Counts, timetable: TimetableSnapshot | null, now: Date): QadaPlanSummary {
  const targets = plan?.targets ?? ALL_UNKNOWN;
  const statuses = new Set(PRAYERS.map((p) => targets[p].status));
  return {
    planId: plan?.planId ?? '', // TODO(contract): logs without a plan have no planId (NAV-01 unknownOnly); see T1 requests
    revision: plan?.revision ?? 0,
    targets,
    activeCount: counts,
    remaining: remaining(targets, counts),
    forecast: forecast(targets, counts, plan?.schedule ?? { slots: [], paused: false }, timetable, now),
    partial: statuses.size === 2,
  };
}

/**
 * NAV-01 Today state. The contract has three kinds, so the design's five map as:
 * unknownOnly → active + chooseRequired; confirmedComplete → targetReached with unknownPrayers non-empty.
 */
export function todayState(plan: QadaPlanRecord | undefined, counts: Counts, lastLogged: PrayerType | null, timetable: TimetableSnapshot | null, now: Date): TodayState {
  if (!plan && PRAYERS.every((p) => counts[p] === 0)) return { kind: 'setup' };
  const summary = planSummary(plan, counts, timetable, now);
  const unknownPrayers = PRAYERS.filter((p) => summary.remaining[p] === null);
  if (targetReached(summary.targets, counts)) return { kind: 'targetReached', plan: summary, unknownPrayers };
  return {
    kind: 'active',
    next: nextPrayer(summary.targets, counts, lastLogged, plan?.schedule.nextOverride ?? null),
    reminder: plan?.schedule.slots.length ? nextReminder(plan.schedule.slots, timetable, now) : null,
    plan: summary,
  };
}

// shortcut: fixed Kuala Lumpur averages when no confirmed timetable; times drift ±30 min over the year, fine for a guide link.
const CLOCK_TIMES = { subuh: '05:50', syuruk: '07:10', zohor: '13:15', asar: '16:35', maghrib: '19:20', isyak: '20:35' };

/** The prayer whose time it is now (Isyak until Subuh); between sunrise and Zohor, the next one (Zohor). */
export function currentPrayer(timetable: TimetableSnapshot | null, now: Date): PrayerType {
  const t = timetable?.days[localDate(now)] ?? CLOCK_TIMES;
  const time = localTime(now);
  if (time < t.subuh) return 'isyak';
  if (time < t.syuruk) return 'subuh';
  return [...PRAYERS].reverse().find((p) => p !== 'subuh' && time >= t[p]) ?? 'zohor';
}
