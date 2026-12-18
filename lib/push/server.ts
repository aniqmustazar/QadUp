// Firestore side of the push routes (04 §6, 05 §6). Route handlers only.
import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import type { ErrorCategory } from '@/lib/contracts/common';
import type { NextDue, PushSettings, TimetableSnapshot } from '@/lib/contracts/schedule';
import { internalError } from '@/lib/server/errors';
import { adminDb } from '@/lib/server/firebaseAdmin';
import { addDay, nextDue, occurrenceDoc, occurrenceKey, type OccurrenceDoc } from './occurrences';

/** Firestore `subscriptions/{subscriptionId}` (03 §3.6). `deleted` keeps only the token hash as a tombstone for idempotent DELETE. */
export interface SubscriptionDoc {
  tokenHash: string; status: 'active' | 'expired' | 'deleted';
  endpoint?: string; keys?: { p256dh: string; auth: string };
  settingsRevision: number; settings?: PushSettings; suspendedSlots: string[];
  createdAt: Date; updatedAt: Date; lastDispatchAt: Date | null; consecutiveFailures: number;
}

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export const randomId = (bytes: 16 | 32): string => randomBytes(bytes).toString('base64url');

const SUBSCRIPTION_ID = /^[A-Za-z0-9_-]{22}$/;                // 128-bit base64url (03 §6)
const TOKEN = /^Bearer ([A-Za-z0-9_-]{43})$/;                  // 256-bit base64url, header only (never a query string)

// TODO(contract): the verified WLY01 snapshot bundle (T2/T6, ADR-03) is not on this branch. Until T0 wires it in
// Phase C, anchored and prep slots resolve as suspended (coverage_unavailable); fixed slots work.
export function getTimetable(version: string | null): TimetableSnapshot | null {
  void version;
  return null;
}

/** Token routes (Proposed limits; QUAL-02 sets only create at 5/hour). Settings with 10 slots stay far below 8 KB. */
export const TOKEN_ROUTE = { maxBytes: 8_192, rate: { limit: 30, windowSec: 60 } };

/** Runs `fn` in one Firestore transaction; any thrown error becomes a logged `internal` 500. */
export async function inTransaction(route: string, fn: (db: Firestore, tx: Transaction) => Promise<Response>): Promise<Response> {
  try {
    const db = adminDb();
    return await db.runTransaction((tx) => fn(db, tx));
  } catch (e) {
    return internalError(route, e);
  }
}

const pendingOf = (db: Firestore, subscriptionId: string) =>
  db.collection('occurrences').where('subscriptionId', '==', subscriptionId).where('status', '==', 'pending');

/** 04 §7 cancelPending: every pending occurrence of the subscription becomes `cancelled`. */
export async function cancelPending(db: Firestore, tx: Transaction, subscriptionId: string): Promise<void> {
  const pending = await tx.get(pendingOf(db, subscriptionId));
  for (const d of pending.docs) tx.update(d.ref, { status: 'cancelled' });
}

export type Authorized = { ref: DocumentReference; sub: SubscriptionDoc };

/** Loads `id` inside `tx` and compares sha256(bearer token) with tokenHash in constant time. */
export async function authorize(db: Firestore, tx: Transaction, id: string, req: Request): Promise<Authorized | { error: ErrorCategory }> {
  const token = TOKEN.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return { error: 'unauthorized' };
  if (!SUBSCRIPTION_ID.test(id)) return { error: 'not_found' };
  const ref = db.collection('subscriptions').doc(id);
  const snap = await tx.get(ref);
  if (!snap.exists) return { error: 'not_found' };
  const sub = snap.data() as SubscriptionDoc;
  const ok = timingSafeEqual(Buffer.from(sha256(token), 'hex'), Buffer.from(sub.tokenHash, 'hex'));
  return ok ? { ref, sub } : { error: 'unauthorized' };
}

/**
 * Cancels every pending occurrence of the subscription and creates the next one per slot (REM-04 "Changes").
 * Firestore transactions need all reads before the first write, so writes are collected and applied at the end.
 */
export async function reschedule(db: Firestore, tx: Transaction, subscriptionId: string, settings: PushSettings, revision: number, now: Date): Promise<{ nextDue: NextDue[]; suspendedSlots: string[] }> {
  const col = db.collection('occurrences');
  const pending = await tx.get(pendingOf(db, subscriptionId));
  const timetable = getTimetable(settings.timetableVersion);
  const created = new Map<string, OccurrenceDoc>();
  const suspendedSlots: string[] = [];

  if (settings.remindersActive) {
    for (const slot of settings.slots) {
      let from: string | undefined;
      for (let tries = 0; tries < 3; tries++) {
        const due = nextDue(slot, settings, timetable, now, from);
        if (due === 'suspended') { suspendedSlots.push(slot.slotId); break; }
        if (!due) break;
        const doc = occurrenceDoc(subscriptionId, slot, due, revision, settings.timetableVersion);
        const key = occurrenceKey(doc);
        const existing = await tx.get(col.doc(key));
        // Reuse the deterministic key unless that day was already claimed, sent or skipped: then try the next day.
        if (!existing.exists || ['pending', 'cancelled'].includes(existing.get('status'))) { created.set(key, doc); break; }
        from = addDay(due.localDate);
      }
    }
  }

  for (const d of pending.docs) if (!created.has(d.id)) tx.update(d.ref, { status: 'cancelled' });
  for (const [key, doc] of created) tx.set(col.doc(key), doc);
  return {
    nextDue: [...created.values()].map((o) => ({ slotId: o.slotId, localDate: o.localDate, dueAt: o.dueAt.toISOString() })),
    suspendedSlots,
  };
}

/** Pending occurrences for GET status. */
export async function pendingDue(db: Firestore, tx: Transaction, subscriptionId: string): Promise<NextDue[]> {
  const snap = await tx.get(pendingOf(db, subscriptionId));
  return snap.docs.map((d) => {
    const o = d.data();
    return { slotId: o.slotId as string, localDate: o.localDate as string, dueAt: (o.dueAt as { toDate(): Date }).toDate().toISOString() };
  });
}
