// SUN-01–SUN-03 persistence. Touches only `sunnahDays` and the install salt; never qada stores (S-14).
import type { SunnahFilters } from '@/lib/contracts/sunnah';
import { planRollover } from '@/lib/sunnah';
import { openQadUpDb } from './open';
import type { SunnahDayRecord } from './schema';

const SALT_KEY = 'installSalt';

/** Random per-install value, created on first use, never sent anywhere (SUN-01). */
// TODO(contract): needs the `meta` store (key string → string) requested from T0; schema v1 does not have it yet.
export async function getInstallSalt(): Promise<string> {
  const db = await openQadUpDb();
  const tx = db.transaction('meta', 'readwrite');
  let salt = await tx.store.get(SALT_KEY);
  if (!salt) {
    salt = crypto.randomUUID();
    await tx.store.put(salt, SALT_KEY);
  }
  await tx.done;
  return salt;
}

/**
 * One transaction: archive past active days and make sure the current day exists (SUN-03, 03 §7).
 * `makeDay(localDate, filtersFromLatestDay)` must be synchronous so the transaction stays open.
 */
export async function rollover(
  today: string,
  makeDay: (localDate: string, filters: SunnahFilters | null) => SunnahDayRecord,
): Promise<SunnahDayRecord> {
  const db = await openQadUpDb();
  const tx = db.transaction('sunnahDays', 'readwrite');
  const days = await tx.store.getAll();
  const { current, archive } = planRollover(today, days);
  for (const d of days) if (archive.includes(d.localDate)) await tx.store.put({ ...d, status: 'archived' });
  let rec = days.find((d) => d.localDate === current);
  if (!rec) {
    const latest = days.reduce<SunnahDayRecord | null>((a, d) => (!a || d.localDate > a.localDate ? d : a), null);
    rec = makeDay(current, latest?.filters ?? null);
    await tx.store.put(rec);
  }
  await tx.done;
  return rec;
}

/** Read-modify-write of one day in one transaction. `fn` is synchronous and may throw to abort without writing. */
export async function updateDay(localDate: string, fn: (rec: SunnahDayRecord) => SunnahDayRecord): Promise<SunnahDayRecord> {
  const db = await openQadUpDb();
  const tx = db.transaction('sunnahDays', 'readwrite');
  let next: SunnahDayRecord;
  try {
    const rec = await tx.store.get(localDate);
    if (!rec) throw new Error(`no Sunnah day ${localDate}`);
    next = fn(rec);
  } catch (e) {
    tx.abort();
    await tx.done.catch(() => {});
    throw e;
  }
  await tx.store.put(next);
  await tx.done;
  return next;
}
