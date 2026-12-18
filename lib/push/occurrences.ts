// The one reminder-record module (03 §3.6, 04 §7): Firestore doc shapes, next-due resolution, occurrence docs and
// the push payload. Used by the push API routes and by the dispatch route. Pure; relative imports only.
import type { PushPayload, PushSettings, TimetableSnapshot } from '../contracts/schedule';
import { localDate } from '../clock';
import { isInQuietHours, nextEligibleDate, resolveSlot } from '../schedule';

export type PushSlot = PushSettings['slots'][number];
export type SnapshotFor = (localDate: string) => TimetableSnapshot | null;

export type OccurrenceKind = 'slot' | 'prep' | 'snooze';
export type OccurrenceStatus = 'pending' | 'claimed' | 'sent' | 'failed' | 'expired' | 'skipped' | 'cancelled';

/** Firestore `subscriptions/{subscriptionId}`. `deleted` keeps only the token hash as a tombstone for idempotent DELETE. */
export interface SubscriptionDoc {
  tokenHash: string; status: 'active' | 'expired' | 'deleted';
  endpoint?: string; keys?: { p256dh: string; auth: string };
  settingsRevision: number; settings?: PushSettings; suspendedSlots: string[];
  createdAt: Date; updatedAt: Date; lastDispatchAt: Date | null; consecutiveFailures: number;
}

/** Firestore `occurrences/{occurrenceKey}`, as written. Dates come back as Timestamps (TTL needs `expiresAt` as one). */
export interface OccurrenceDoc {
  schemaVersion: 1; subscriptionId: string; slotId: string; kind: OccurrenceKind; localDate: string;
  settingsRevision: number; timetableVersion: string | null;
  dueAt: Date; expiresAt: Date; status: OccurrenceStatus; leaseUntil: Date | null; attempts: number;
  workerRunId: string | null; lastErrorCategory: string | null; sentAt: Date | null; providerStatus: number | null;
}

export type Due = { localDate: string; dueAt: Date; timetableVersion: string | null };

/** DISPATCH_FRESHNESS_SECONDS etc.: unset means the default; anything but a positive integer is a config error. */
export function envPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
  return n;
}

/** expiresAt = dueAt + freshness (ADR-05). The API and the dispatcher read the same variable so they agree. */
export const freshnessSec = (): number => envPositiveInt('DISPATCH_FRESHNESS_SECONDS', 600);

/** `<subscriptionId>_<slotId>_<localDate>_<kind>` (03 §6). Snooze appends its due minute so repeats collapse. */
export const occurrenceKey = (o: Pick<OccurrenceDoc, 'subscriptionId' | 'slotId' | 'localDate' | 'kind'>, suffix?: string): string =>
  [o.subscriptionId, o.slotId, o.localDate, o.kind, suffix].filter(Boolean).join('_');

export const addDay = (date: string): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * First due time of `slot` strictly after `after` (and after pausedUntil), starting at local date `from`,
 * skipping quiet hours (ADR-06). 'suspended' = outside timetable coverage, never extrapolated (06 §4);
 * null = nothing within 14 tries.
 */
export function nextDue(slot: PushSlot, settings: PushSettings, snapshotFor: SnapshotFor, after: Date, from?: string): Due | 'suspended' | null {
  const paused = settings.pausedUntil ? new Date(settings.pausedUntil) : null;
  const floor = paused && paused > after ? paused : after;
  let date = from && from > localDate(floor) ? from : localDate(floor);
  for (let i = 0; i < 14; i++) {
    date = nextEligibleDate(slot, date);
    const snapshot = slot.kind === 'fixed' ? null : snapshotFor(date);
    const r = resolveSlot(slot, date, snapshot);
    if (r.suspended) return 'suspended';
    const dueAt = new Date(r.dueAt);
    if (dueAt > floor && !isInQuietHours(r.localTime, settings.quietHours)) return { localDate: date, dueAt, timetableVersion: snapshot?.version ?? null };
    date = addDay(date);
  }
  return null;
}

export function occurrenceDoc(subscriptionId: string, slot: PushSlot, due: Due, settingsRevision: number, freshness = freshnessSec()): OccurrenceDoc {
  return {
    schemaVersion: 1, subscriptionId, slotId: slot.slotId, kind: slot.kind === 'prep' ? 'prep' : 'slot', localDate: due.localDate,
    settingsRevision, timetableVersion: due.timetableVersion, dueAt: due.dueAt, expiresAt: new Date(due.dueAt.getTime() + freshness * 1000),
    status: 'pending', leaseUntil: null, attempts: 0, workerRunId: null, lastErrorCategory: null, sentAt: null, providerStatus: null,
  };
}

// Generic copy only (REM-04, S-15): no counts, prayer names or plan data. BM prep line awaits G-10 copy review.
const COPY = {
  checkin: { ms: 'Semakan yang dirancang sudah tiba', en: 'Your planned check-in is ready' },
  prep: { ms: 'Masa untuk bersedia bagi solat seterusnya', en: 'Time to get ready for the next prayer' },
} as const;

export function buildPayload(kind: OccurrenceKind, locale: 'ms' | 'en', slotId: string): PushPayload {
  const template = kind === 'prep' ? 'prep' : 'checkin';
  return {
    v: 1, template, locale, title: 'QadUp', body: COPY[template][locale],
    url: kind === 'prep' ? '/today?src=push&ctx=prep' : '/today?src=push', tag: slotId,
  };
}
