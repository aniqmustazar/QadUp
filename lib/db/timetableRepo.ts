// REM-01: browser copy of the versioned timetable snapshot (C-01: the content file is authoritative).
import type { TimetableSnapshot } from '@/lib/contracts/schedule';
import { openQadUpDb } from './open';

export async function getTimetable(zone: 'WLY01', version: string): Promise<TimetableSnapshot | null> {
  const db = await openQadUpDb();
  return (await db.get('timetables', [zone, version])) ?? null;
}

/** Store `snapshot` and drop older versions of the same zone in one transaction (a newer served version replaces the cache). */
export async function saveTimetable(snapshot: TimetableSnapshot): Promise<void> {
  const db = await openQadUpDb();
  const tx = db.transaction('timetables', 'readwrite');
  for (const old of await tx.store.getAll()) {
    if (old.zone === snapshot.zone && old.version !== snapshot.version) await tx.store.delete([old.zone, old.version]);
  }
  await tx.store.put(snapshot);
  await tx.done;
}
