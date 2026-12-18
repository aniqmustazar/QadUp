// Pure reminder rules shared by the worker (and, if T0 moves them, the push API): no Firestore, no I/O.
import type { PushPayload, PushSettings, TimetableSnapshot } from '../../lib/contracts/schedule';
import { isInQuietHours, nextEligibleDate, resolveSlot } from '../../lib/schedule';

export type PushSlot = PushSettings['slots'][number];
export type OccurrenceKind = 'slot' | 'prep' | 'snooze';
export type OccurrenceStatus = 'pending' | 'claimed' | 'sent' | 'failed' | 'expired' | 'skipped' | 'cancelled';

// TODO(contract): Firestore document shapes (03 §3.6), shared with T3's routes. Instants are written as JS Date
// and read back as Firestore Timestamp (`toMillis()`); `expiresAt` must be a Timestamp for the TTL policy.
interface Ts { toMillis(): number }
export interface SubscriptionDoc {
  schemaVersion: 1; tokenHash: string; endpoint: string; keys: { p256dh: string; auth: string };
  status: 'active' | 'expired'; settingsRevision: number; settings: PushSettings;
  createdAt: Ts; updatedAt: Ts; lastDispatchAt: Ts | null; consecutiveFailures: number;
}
export interface OccurrenceDoc {
  schemaVersion: 1; subscriptionId: string; slotId: string; kind: OccurrenceKind; localDate: string;
  settingsRevision: number; timetableVersion: string | null; dueAt: Ts; expiresAt: Ts;
  status: OccurrenceStatus; leaseUntil: Ts | null; attempts: number; workerRunId: string | null;
  lastErrorCategory: string | null; sentAt: Ts | null; providerStatus: number | null;
}

export type SnapshotFor = (localDate: string) => TimetableSnapshot | null;

export const occurrenceKey = (subscriptionId: string, slotId: string, localDate: string, kind: OccurrenceKind) =>
  `${subscriptionId}_${slotId}_${localDate}_${kind}`;

export const addDays = (localDate: string, n: number) => {
  const [y, m, d] = localDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * materializeNext (04 §7): first eligible local date ≥ `fromLocalDate` that is inside coverage and outside quiet
 * hours. Returns null when coverage runs out (never extrapolate, 06 §4) or nothing fits in 14 days.
 */
export function nextOccurrence(
  subscriptionId: string, settingsRevision: number, settings: PushSettings, slot: PushSlot,
  fromLocalDate: string, snapshotFor: SnapshotFor, freshnessSec: number,
): { key: string; doc: Omit<OccurrenceDoc, 'dueAt' | 'expiresAt'> & { dueAt: Date; expiresAt: Date } } | null {
  const kind: OccurrenceKind = slot.kind === 'prep' ? 'prep' : 'slot';
  let date = fromLocalDate;
  for (let i = 0; i < 14; i++) {
    date = nextEligibleDate(slot, date);
    const snapshot = snapshotFor(date);
    const r = resolveSlot(slot, date, snapshot);
    if (r.suspended) return null;
    if (!isInQuietHours(r.localTime, settings.quietHours)) {
      const dueAt = new Date(r.dueAt);
      return {
        key: occurrenceKey(subscriptionId, slot.slotId, date, kind),
        doc: {
          schemaVersion: 1, subscriptionId, slotId: slot.slotId, kind, localDate: date, settingsRevision,
          timetableVersion: slot.kind === 'fixed' ? null : (snapshot?.version ?? null),
          dueAt, expiresAt: new Date(dueAt.getTime() + freshnessSec * 1000),
          status: 'pending', leaseUntil: null, attempts: 0, workerRunId: null,
          lastErrorCategory: null, sentAt: null, providerStatus: null,
        },
      };
    }
    date = addDays(date, 1);
  }
  return null;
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
