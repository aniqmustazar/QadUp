// QAD-08: completion log keyed by completionId (ADR-04). Entries are never hard-deleted here (plan delete clears them in planRepo).
import { PRAYERS, entryCount, type LogCompletionInput, type PrayerType, type QadaLogEntry } from '@/lib/contracts/qada';
import { localDate } from '@/lib/clock';
import { openQadUpDb } from './open';
import { PLAN_KEY } from './schema';

export class LogNotFoundError extends Error {
  constructor() { super('not_found'); this.name = 'LogNotFoundError'; }
}

/** The plan refuses this log: no plan, prayer not in it, or more than what is left. */
export class NotLoggableError extends Error {
  constructor(readonly reason: 'no_plan' | 'not_in_plan' | 'nothing_remaining' | 'over_remaining') { super(reason); this.name = 'NotLoggableError'; }
}

/**
 * One entry per completionId: a repeat `add` is `alreadySaved`. The prayer must have a confirmed target above 0 and
 * `count` (default 1) must not exceed what is left; checked in the same transaction as the write. A met override is cleared.
 */
export async function add(input: LogCompletionInput, now: Date): Promise<'saved' | 'alreadySaved'> {
  const tx = (await openQadUpDb()).transaction(['qadaLog', 'qadaPlan'], 'readwrite');
  try {
    const { completionId, prayer, source } = input; // copy only known fields into the record
    const count = input.count ?? 1;
    const log = tx.objectStore('qadaLog');
    if (await log.get(completionId)) { await tx.done; return 'alreadySaved'; } // a retry after success stays idempotent
    const plans = tx.objectStore('qadaPlan');
    const plan = await plans.get(PLAN_KEY);
    const target = plan?.targets[prayer];
    if (!plan || !target) throw new NotLoggableError('no_plan');
    if (target.status !== 'confirmed' || target.value === 0) throw new NotLoggableError('not_in_plan');
    const done = (await log.index('byPrayerState').getAll([prayer, 'active'])).reduce((n, e) => n + entryCount(e), 0);
    const left = Math.max(target.value - done, 0);
    if (left === 0) throw new NotLoggableError('nothing_remaining');
    if (!Number.isInteger(count) || count < 1 || count > left) throw new NotLoggableError('over_remaining');
    await log.add({ completionId, prayer, source, count, localDate: localDate(now), recordedAt: now.toISOString(), state: 'active' });
    if (plan.schedule.nextOverride === prayer) {
      await plans.put({ ...plan, schedule: { ...plan.schedule, nextOverride: null } }, PLAN_KEY);
    }
    await tx.done; // progress recomputes only after commit
    return 'saved';
  } catch (e) {
    tx.done.catch(() => {}); // the failed request aborted the transaction; its rejection is handled here
    if ((e as DOMException)?.name === 'ConstraintError') return 'alreadySaved';
    throw e;
  }
}

export async function undo(completionId: string, now: Date): Promise<'undone' | 'alreadyUndone'> {
  const tx = (await openQadUpDb()).transaction('qadaLog', 'readwrite');
  const rec = await tx.store.get(completionId);
  if (!rec) throw new LogNotFoundError();
  if (rec.state === 'undone') return 'alreadyUndone';
  await tx.store.put({ ...rec, state: 'undone', undoneAt: now.toISOString() });
  await tx.done;
  return 'undone';
}

/** Active prayers per type (sum of entry counts) from the byPrayerState index. */
export async function activeCounts(): Promise<Record<PrayerType, number>> {
  const db = await openQadUpDb();
  const counts = await Promise.all(PRAYERS.map(async (p) =>
    (await db.getAllFromIndex('qadaLog', 'byPrayerState', [p, 'active'])).reduce((n, e) => n + entryCount(e), 0)));
  return Object.fromEntries(PRAYERS.map((p, i) => [p, counts[i]])) as Record<PrayerType, number>;
}

/** Prayer of the most recent active entry, for the QAD-05 cycle. */
export async function lastActivePrayer(): Promise<PrayerType | null> {
  const tx = (await openQadUpDb()).transaction('qadaLog');
  let latest: QadaLogEntry | null = null;
  // Newest local date first; within one date pick the latest recordedAt.
  for await (const cur of tx.store.index('byLocalDate').iterate(null, 'prev')) {
    if (latest && cur.value.localDate !== latest.localDate) break;
    if (cur.value.state === 'active' && (!latest || cur.value.recordedAt > latest.recordedAt)) latest = cur.value;
  }
  return latest?.prayer ?? null;
}

/** History, newest first, including undone entries (the UI shows their state). */
export async function list(): Promise<QadaLogEntry[]> {
  const all = await (await openQadUpDb()).getAll('qadaLog');
  return all.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}

/** Plan restart: every active entry becomes undone (kept in history, like a single undo). */
export async function undoAll(now: Date): Promise<void> {
  const tx = (await openQadUpDb()).transaction('qadaLog', 'readwrite');
  for await (const cur of tx.store.iterate()) {
    if (cur.value.state === 'active') await cur.update({ ...cur.value, state: 'undone', undoneAt: now.toISOString() });
  }
  await tx.done;
}
