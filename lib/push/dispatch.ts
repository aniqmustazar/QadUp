// dispatchDueReminders core (04 §7, 06 §5, REM-04), called by app/api/push/dispatch every minute.
// Moved from functions/src/dispatch.ts. Firestore and the push sender are injected for emulator tests.
// Values are written as Date (Firestore stores Timestamps), so this file needs no firebase-admin value import.
import type { DocumentReference, Firestore, QueryDocumentSnapshot, WriteBatch } from 'firebase-admin/firestore';
import { localDate, localTime } from '../clock';
import { isInQuietHours } from '../schedule';
import { addDay, buildPayload, nextDue, occurrenceDoc, occurrenceKey, type OccurrenceDoc, type SnapshotFor, type SubscriptionDoc } from './occurrences';

interface Ts { toMillis(): number }
/** An occurrence as read back: instants are Firestore Timestamps. */
type StoredOccurrence = Omit<OccurrenceDoc, 'dueAt' | 'expiresAt' | 'leaseUntil' | 'sentAt'> & { dueAt: Ts; expiresAt: Ts; leaseUntil: Ts | null };
type ActiveSub = SubscriptionDoc & Required<Pick<SubscriptionDoc, 'endpoint' | 'keys' | 'settings'>>;

export const MAX_ATTEMPTS = 3;                               // ADR-05
const TIME_BUDGET_MS = 50_000;                               // 06 §5: leftovers wait for the next minute
const CONCURRENCY = 20;

/** Resolves on 2xx. Rejects with `{ statusCode }` for provider errors; no statusCode means a network error. */
export type SendPush = (sub: Pick<ActiveSub, 'endpoint' | 'keys'>, payload: string) => Promise<{ statusCode: number }>;

export interface DispatchDeps {
  db: Firestore; send: SendPush; snapshotFor: SnapshotFor; now: () => Date; runId: string;
  batchLimit: number; leaseSec: number; freshnessSec: number;
}

export type Outcome = 'sent' | 'retry' | 'failed' | 'expired' | 'skipped' | 'cancelled' | 'lost' | 'error';
type Next = { ref: DocumentReference; doc: object } | null;

export async function dispatchDueReminders(deps: DispatchDeps): Promise<Record<Outcome, number>> {
  const { db, now, batchLimit } = deps;
  const start = now().getTime();
  const occ = db.collection('occurrences');
  const [due, stalled] = await Promise.all([
    occ.where('status', '==', 'pending').where('dueAt', '<=', now()).orderBy('dueAt').limit(batchLimit).get(),
    occ.where('status', '==', 'claimed').where('leaseUntil', '<=', now()).limit(batchLimit).get(),
  ]);
  const counts: Record<Outcome, number> = { sent: 0, retry: 0, failed: 0, expired: 0, skipped: 0, cancelled: 0, lost: 0, error: 0 };
  const docs = [...due.docs, ...stalled.docs].slice(0, batchLimit);
  for (let i = 0; i < docs.length && now().getTime() - start < TIME_BUDGET_MS; i += CONCURRENCY) {
    const outcomes = await Promise.all(docs.slice(i, i + CONCURRENCY).map((d) => handle(d, deps).catch((): Outcome => 'error')));
    for (const o of outcomes) counts[o]++;
  }
  return counts;
}

async function handle(snap: QueryDocumentSnapshot, deps: DispatchDeps): Promise<Outcome> {
  const { db, now, runId } = deps;
  const ref = snap.ref;

  // 1. Transactional claim: only one overlapping run moves pending/lapsed-claimed → claimed (QS-03, QS-04).
  const claim = await db.runTransaction(async (tx) => {
    const o = (await tx.get(ref)).data() as StoredOccurrence | undefined;
    const t = now().getTime();
    if (!o || o.schemaVersion > 1) return { outcome: 'lost' as const };  // unknown newer schema: leave it (03 §10)
    const claimable = (o.status === 'pending' && o.dueAt.toMillis() <= t)
      || (o.status === 'claimed' && (o.leaseUntil?.toMillis() ?? 0) <= t);
    if (!claimable) return { outcome: 'lost' as const };

    const subRef = db.collection('subscriptions').doc(o.subscriptionId);
    const stored = (await tx.get(subRef)).data() as SubscriptionDoc | undefined;
    // A tombstone or half-written doc has no endpoint/settings: treat it like an inactive subscription.
    const sub = stored?.status === 'active' && stored.endpoint && stored.keys && stored.settings ? stored as ActiveSub : undefined;
    const slot = sub?.settings.slots.find((s) => s.slotId === o.slotId);
    // Materialize the next day; never after a snooze, which is one-off (ADR-14).
    const due = sub && slot && o.kind !== 'snooze'
      ? nextDue(slot, sub.settings, deps.snapshotFor, now(), maxDate(addDay(o.localDate), localDate(now()))) : null;
    const n = due && due !== 'suspended' ? occurrenceDoc(o.subscriptionId, slot!, due, sub!.settingsRevision, deps.freshnessSec) : null;
    const nextRef = n ? db.collection('occurrences').doc(occurrenceKey(n)) : null;
    const next: Next = n && nextRef && !(await tx.get(nextRef)).exists ? { ref: nextRef, doc: n } : null;
    const finish = (status: StoredOccurrence['status'], lastErrorCategory: string, materialize: boolean) => {
      tx.update(ref, { status, lastErrorCategory, leaseUntil: null, workerRunId: runId });
      if (materialize && next) tx.create(next.ref, next.doc);
      return { outcome: status as Outcome };
    };

    // Superseded or turned off: the API already cancelled and recreated, so no next occurrence here.
    if (!sub) return finish('cancelled', 'inactive', false);
    if (!slot || sub.settingsRevision !== o.settingsRevision) return finish('skipped', 'superseded', false);
    if (!sub.settings.remindersActive) return finish('cancelled', 'reminders_inactive', false);
    // Dropped but the schedule continues (06 §5, ADR-06).
    if (t > o.expiresAt.toMillis()) return finish('failed', 'late', true);
    if (o.attempts >= MAX_ATTEMPTS) return finish('failed', 'attempts_exhausted', true);
    if (sub.settings.pausedUntil && t < Date.parse(sub.settings.pausedUntil)) return finish('skipped', 'paused', true);
    if (isInQuietHours(localTime(new Date(o.dueAt.toMillis())), sub.settings.quietHours)) return finish('skipped', 'quiet_hours', true);

    tx.update(ref, { status: 'claimed', leaseUntil: new Date(t + deps.leaseSec * 1000), attempts: o.attempts + 1, workerRunId: runId });
    return { outcome: 'claimed' as const, o, sub, next };
  });
  if (claim.outcome !== 'claimed') return claim.outcome;
  const { o, sub, next } = claim;
  const subRef = db.collection('subscriptions').doc(o.subscriptionId);

  // 2. Send outside the transaction: generic payload only (TTL and urgency are set by the sender).
  let statusCode: number | undefined;
  try {
    statusCode = (await deps.send({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(buildPayload(o.kind, sub.settings.locale, o.slotId)))).statusCode;
  } catch (e) {
    statusCode = (e as { statusCode?: number }).statusCode;
  }

  if (statusCode !== undefined && statusCode < 300) {
    // Accepted, which is not proof of display (06 §6). Mark sent, materialize the next day.
    await commit(db, (b) => {
      b.update(ref, { status: 'sent', sentAt: now(), leaseUntil: null, providerStatus: statusCode, lastErrorCategory: null });
      b.update(subRef, { lastDispatchAt: now(), consecutiveFailures: 0 });
    }, next);
    return 'sent';
  }
  if (statusCode === 404 || statusCode === 410) return expireSubscription(db, ref, subRef, o.subscriptionId, statusCode, now());

  const retryable = statusCode === undefined || statusCode === 429 || statusCode >= 500;
  const retryAt = now().getTime() + 30_000 * 2 ** o.attempts;   // 30 s after attempt 1, 60 s after attempt 2
  const failures = (sub.consecutiveFailures ?? 0) + 1;
  if (retryable && o.attempts + 1 < MAX_ATTEMPTS && retryAt < o.expiresAt.toMillis()) {
    await commit(db, (b) => {
      b.update(ref, { status: 'pending', dueAt: new Date(retryAt), leaseUntil: null, providerStatus: statusCode ?? null, lastErrorCategory: 'provider_unavailable' });
      b.update(subRef, { consecutiveFailures: failures });
    }, null);
    return 'retry';
  }
  await commit(db, (b) => {
    b.update(ref, { status: 'failed', leaseUntil: null, providerStatus: statusCode ?? null, lastErrorCategory: retryable ? 'provider_unavailable' : 'provider_rejected' });
    b.update(subRef, { consecutiveFailures: failures });
  }, next);
  return 'failed';
}

/** Writes plus the next occurrence; if that key was created concurrently (ALREADY_EXISTS), still commit the writes. */
async function commit(db: Firestore, write: (b: WriteBatch) => void, next: Next) {
  const b = db.batch();
  write(b);
  if (next) b.create(next.ref, next.doc);
  try { await b.commit(); } catch (e) {
    if (!next) throw e;
    const retry = db.batch();
    write(retry);
    await retry.commit();
  }
}

/** 404/410: the browser subscription is gone. Expire it and cancel every pending occurrence (QS-06). */
async function expireSubscription(db: Firestore, ref: DocumentReference, subRef: DocumentReference, subscriptionId: string, statusCode: number, now: Date): Promise<Outcome> {
  const pending = await db.collection('occurrences')
    .where('subscriptionId', '==', subscriptionId).where('status', '==', 'pending').get();
  const batch = db.batch();
  batch.update(ref, { status: 'expired', leaseUntil: null, providerStatus: statusCode, lastErrorCategory: 'subscription_expired' });
  batch.update(subRef, { status: 'expired', updatedAt: now });
  for (const d of pending.docs) batch.update(d.ref, { status: 'cancelled', lastErrorCategory: 'subscription_expired' });
  await batch.commit();
  return 'expired';
}

const maxDate = (a: string, b: string) => (a > b ? a : b);
