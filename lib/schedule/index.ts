// REM-01, REM-02. Pure and importable by the Functions worker (ADR-03): no browser APIs, no '@/' alias, relative imports only.
// Times in the snapshot are local HH:mm; UTC conversion goes through the IANA zone in lib/clock, never a fixed offset (A-01).
import { localDate as toLocalDate, localTime as toLocalTime } from '../clock';
import type { NextReminder, ScheduleSlot, TimetableAvailability, TimetableDay, TimetableSnapshot } from '../contracts/schedule';

/** The fields both the client ScheduleSlot and the server PushSlot carry. */
export type SlotRule = Pick<ScheduleSlot, 'slotId' | 'kind' | 'anchor' | 'offsetMinutes' | 'fixedTime' | 'weekdays'>;

export type ResolvedSlot =
  | { suspended: false; slotId: string; kind: ScheduleSlot['kind']; localDate: string; localTime: string; dueAt: string } // dueAt ISO UTC
  | { suspended: true; slotId: string; reason: 'coverage_unavailable' };

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` + n civil days. */
export function addDays(localDate: string, n: number): string {
  return new Date(Date.parse(`${localDate}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** ISO weekday 1 (Mon) … 7 (Sun) of a civil date. */
export function isoWeekday(localDate: string): number {
  return new Date(`${localDate}T00:00:00Z`).getUTCDay() || 7;
}

/** The day's row when the snapshot is usable for `localDate`: verified, inside coverage, row present (REM-01). */
function usableDay(timetable: TimetableSnapshot | null, localDate: string): TimetableDay | null {
  if (!timetable?.source.verifiedAt) return null;
  if (localDate < timetable.coveredFrom || localDate > timetable.coveredTo) return null;
  return timetable.days[localDate] ?? null;
}

/**
 * Coverage of `localDate` by the snapshot, given the user's zone confirmation (REM-01, 06 §4).
 * zone null + confirmed = the user said WLY01 does not cover them → zoneMismatch.
 * An unverified file or a missing row counts as `missing`. "Ending soon" is derived by the UI from `coveredTo`.
 */
export function timetableAvailability(
  timetable: TimetableSnapshot | null,
  opts: { zone: 'WLY01' | null; coverageConfirmed: boolean; localDate: string },
): TimetableAvailability {
  if (!opts.coverageConfirmed) return { status: 'notConfirmed' };
  if (opts.zone === null || (timetable && timetable.zone !== opts.zone)) return { status: 'zoneMismatch' };
  if (!timetable) return { status: 'missing' };
  if (opts.localDate > timetable.coveredTo) return { status: 'expired' };
  if (!usableDay(timetable, opts.localDate)) return { status: 'missing' };
  return { status: 'covered', zone: timetable.zone, version: timetable.version, coveredTo: timetable.coveredTo };
}

/**
 * Resolve one slot on one local date (the anchor's date). Anchored and prep slots are anchor adhan + signed
 * `offsetMinutes` (prep uses a negative offset, e.g. Isyak −15, 04 §6) and suspend outside coverage; fixed slots never do.
 * The result's localDate can be the next day when the offset crosses midnight (REM-02).
 * Callers pass `timetable: null` when the user has not confirmed WLY01.
 */
export function resolveSlot(slot: SlotRule, localDate: string, timetable: TimetableSnapshot | null): ResolvedSlot {
  if (slot.kind === 'fixed') {
    if (!slot.fixedTime) throw new RangeError(`fixed slot ${slot.slotId} has no fixedTime`);
    return { suspended: false, slotId: slot.slotId, kind: slot.kind, localDate, localTime: slot.fixedTime, dueAt: localToUtc(localDate, slot.fixedTime) };
  }
  const day = usableDay(timetable, localDate);
  if (!day || !slot.anchor) return { suspended: true, slotId: slot.slotId, reason: 'coverage_unavailable' };
  const at = new Date(Date.parse(localToUtc(localDate, day[slot.anchor])) + (slot.offsetMinutes ?? 0) * 60_000);
  return { suspended: false, slotId: slot.slotId, kind: slot.kind, localDate: toLocalDate(at), localTime: toLocalTime(at), dueAt: at.toISOString() };
}

/** First local date ≥ `fromLocalDate` whose ISO weekday is in `slot.weekdays`. */
export function nextEligibleDate(slot: SlotRule, fromLocalDate: string): string {
  for (let i = 0; i < 7; i++) {
    const d = addDays(fromLocalDate, i);
    if (slot.weekdays.includes(isoWeekday(d))) return d;
  }
  throw new RangeError(`slot ${slot.slotId} has no valid weekdays`); // the contract requires ≥ 1 weekday in 1–7
}

/** True when `localTime` falls inside quiet hours [start, end), which may wrap midnight. Quiet hours skip, ADR-06. */
export function isInQuietHours(localTime: string, quietHours: { start: string; end: string } | null): boolean {
  if (!quietHours || quietHours.start === quietHours.end) return false;
  const { start, end } = quietHours;
  return start < end ? localTime >= start && localTime < end : localTime >= start || localTime < end;
}

/** Local date + local time in Asia/Kuala_Lumpur → ISO UTC instant. */
export function localToUtc(localDate: string, localTime: string): string {
  const asUtc = Date.parse(`${localDate}T${localTime}:00Z`);
  if (Number.isNaN(asUtc)) throw new RangeError(`invalid local date/time ${localDate} ${localTime}`);
  const probe = new Date(asUtc);
  const offsetMs = Date.parse(`${toLocalDate(probe)}T${toLocalTime(probe)}:00Z`) - asUtc;
  return new Date(asUtc - offsetMs).toISOString();
}

/**
 * Next reminder across active slots strictly after `now`, for Today (REM-02).
 * Prefers the earliest resolvable occurrence; if every active slot is suspended, returns the earliest suspended one
 * with `localTime: ''` (time unknown without a usable timetable row) so Today can show "paused: timetable unavailable".
 */
export function nextReminder(slots: ScheduleSlot[], timetable: TimetableSnapshot | null, now: Date): NextReminder | null {
  const today = toLocalDate(now);
  let best: NextReminder | null = null;
  let bestDueAt = '';
  let firstSuspended: NextReminder | null = null;
  for (const slot of slots) {
    if (!slot.active) continue;
    // Start yesterday: a late anchor plus offset (Isyak + 240) can land after midnight today. 8 days covers a full week.
    for (let i = -1; i <= 7; i++) {
      const d = addDays(today, i);
      if (!slot.weekdays.includes(isoWeekday(d))) continue;
      const r = resolveSlot(slot, d, timetable);
      if (r.suspended) {
        if (i >= 0 && (!firstSuspended || d < firstSuspended.localDate)) {
          firstSuspended = { slotId: slot.slotId, kind: slot.kind, localDate: d, localTime: '', suspended: true };
        }
        continue;
      }
      if (Date.parse(r.dueAt) <= now.getTime()) continue;
      if (!best || r.dueAt < bestDueAt) {
        best = { slotId: r.slotId, kind: r.kind, localDate: r.localDate, localTime: r.localTime, suspended: false };
        bestDueAt = r.dueAt;
      }
      break;
    }
  }
  return best ?? firstSuspended;
}
