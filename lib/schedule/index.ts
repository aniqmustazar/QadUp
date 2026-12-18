// STUB — owned by T2. Keep these signatures; replace the bodies.
// Pure and importable by the Functions worker (ADR-03): no browser APIs, no '@/' alias, relative imports only.
import type { NextReminder, ScheduleSlot, TimetableAvailability, TimetableSnapshot } from '../contracts/schedule';

const notImplemented = (): never => { throw new Error('not implemented: owned by T2'); };

/** The fields both the client ScheduleSlot and the server PushSlot carry. */
export type SlotRule = Pick<ScheduleSlot, 'slotId' | 'kind' | 'anchor' | 'offsetMinutes' | 'fixedTime' | 'weekdays'>;

export type ResolvedSlot =
  | { suspended: false; slotId: string; kind: ScheduleSlot['kind']; localDate: string; localTime: string; dueAt: string } // dueAt ISO UTC
  | { suspended: true; slotId: string; reason: 'coverage_unavailable' };

/** Coverage of `localDate` by the snapshot, given the user's zone confirmation (REM-01). */
export function timetableAvailability(
  timetable: TimetableSnapshot | null,
  opts: { zone: 'WLY01' | null; coverageConfirmed: boolean; localDate: string },
): TimetableAvailability {
  void timetable; void opts;
  return notImplemented();
}

/** Resolve one slot on one local date. Anchored and prep slots suspend outside coverage; fixed slots never do. */
export function resolveSlot(slot: SlotRule, localDate: string, timetable: TimetableSnapshot | null): ResolvedSlot {
  void slot; void localDate; void timetable;
  return notImplemented();
}

/** First local date ≥ `fromLocalDate` whose ISO weekday is in `slot.weekdays`. */
export function nextEligibleDate(slot: SlotRule, fromLocalDate: string): string {
  void slot; void fromLocalDate;
  return notImplemented();
}

/** True when `localTime` falls inside quiet hours (which may wrap midnight). Quiet hours skip, ADR-06. */
export function isInQuietHours(localTime: string, quietHours: { start: string; end: string } | null): boolean {
  void localTime; void quietHours;
  return notImplemented();
}

/** Local date + local time in Asia/Kuala_Lumpur → ISO UTC instant. */
export function localToUtc(localDate: string, localTime: string): string {
  void localDate; void localTime;
  return notImplemented();
}

/** Next reminder across active slots strictly after `now`, for Today (REM-02). */
export function nextReminder(slots: ScheduleSlot[], timetable: TimetableSnapshot | null, now: Date): NextReminder | null {
  void slots; void timetable; void now;
  return notImplemented();
}
