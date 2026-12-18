// Occurrence documents and next-due resolution (03 §3.6, 04 §7 materializeNext).
// Pure and relative imports only, so T4's worker bundles this same file with lib/schedule (ADR-03).
import type { PushSettings, TimetableSnapshot } from '../contracts/schedule';
import { localDate } from '../clock';
import { isInQuietHours, nextEligibleDate, resolveSlot } from '../schedule';

export type PushSlot = PushSettings['slots'][number];

export const FRESHNESS_MS = 600_000;               // expiresAt = dueAt + 10 min (ADR-05)

export type OccurrenceStatus = 'pending' | 'claimed' | 'sent' | 'failed' | 'expired' | 'skipped' | 'cancelled';

/** Firestore `occurrences/{occurrenceKey}`. Dates are Firestore Timestamps once stored (TTL needs a timestamp). */
export interface OccurrenceDoc {
  schemaVersion: 1; subscriptionId: string; slotId: string; kind: 'slot' | 'prep' | 'snooze'; localDate: string;
  settingsRevision: number; timetableVersion: string | null;
  dueAt: Date; expiresAt: Date; status: OccurrenceStatus; leaseUntil: Date | null; attempts: number;
}

export type Due = { localDate: string; dueAt: Date };

/** `<subscriptionId>_<slotId>_<localDate>_<kind>` (03 §6). Snooze appends its due minute so repeats collapse. */
export const occurrenceKey = (o: Pick<OccurrenceDoc, 'subscriptionId' | 'slotId' | 'localDate' | 'kind'>, suffix?: string): string =>
  [o.subscriptionId, o.slotId, o.localDate, o.kind, suffix].filter(Boolean).join('_');

export const addDay = (date: string): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * First due time of `slot` strictly after `after` (and after pausedUntil), starting at local date `from`,
 * skipping quiet hours (ADR-06). 'suspended' = outside timetable coverage; null = nothing within 14 tries.
 */
export function nextDue(slot: PushSlot, settings: PushSettings, timetable: TimetableSnapshot | null, after: Date, from?: string): Due | 'suspended' | null {
  const paused = settings.pausedUntil ? new Date(settings.pausedUntil) : null;
  const floor = paused && paused > after ? paused : after;
  let date = from && from > localDate(floor) ? from : localDate(floor);
  for (let i = 0; i < 14; i++) {
    date = nextEligibleDate(slot, date);
    const r = resolveSlot(slot, date, timetable);
    if (r.suspended) return 'suspended';
    const dueAt = new Date(r.dueAt);
    if (dueAt > floor && !isInQuietHours(r.localTime, settings.quietHours)) return { localDate: date, dueAt };
    date = addDay(date);
  }
  return null;
}

export function occurrenceDoc(subscriptionId: string, slot: PushSlot, due: Due, settingsRevision: number, timetableVersion: string | null): OccurrenceDoc {
  return {
    schemaVersion: 1, subscriptionId, slotId: slot.slotId, kind: slot.kind === 'prep' ? 'prep' : 'slot', localDate: due.localDate,
    settingsRevision, timetableVersion, dueAt: due.dueAt, expiresAt: new Date(due.dueAt.getTime() + FRESHNESS_MS),
    status: 'pending', leaseUntil: null, attempts: 0,
  };
}
