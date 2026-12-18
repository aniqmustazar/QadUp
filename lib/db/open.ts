// Browser only. Repositories own transactions; screens never call this directly.
import { deleteDB, openDB, type IDBPDatabase } from 'idb';
import { DB_NAME, DB_VERSION, type QadUpDB } from './schema';

let dbPromise: Promise<IDBPDatabase<QadUpDB>> | null = null;

export function openQadUpDb(): Promise<IDBPDatabase<QadUpDB>> {
  dbPromise ??= openDB<QadUpDB>(DB_NAME, DB_VERSION, {
    // Migrations stay additive (03 §10): add `if (oldVersion < 2)` blocks, never edit this one.
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('qadaPlan');
        const log = db.createObjectStore('qadaLog', { keyPath: 'completionId' });
        log.createIndex('byPrayerState', ['prayer', 'state']);
        log.createIndex('byLocalDate', 'localDate');
        db.createObjectStore('drafts', { keyPath: 'draftId' });
        db.createObjectStore('preferences');
        db.createObjectStore('timetables', { keyPath: ['zone', 'version'] });
        db.createObjectStore('pushRegistration');
        db.createObjectStore('tanyaThreads', { keyPath: 'threadId' }).createIndex('byLastActivity', 'lastActivityAt');
        db.createObjectStore('tanyaMessages', { keyPath: 'messageId' }).createIndex('byThreadSeq', ['threadId', 'seq']);
        db.createObjectStore('sunnahDays', { keyPath: 'localDate' });
        db.createObjectStore('meta');
      }
    },
    // Another tab upgraded or deleted the database: close so it is not blocked, reopen on next call.
    blocking() { void closeQadUpDb(); },
    terminated() { dbPromise = null; },
  }).catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}

export async function closeQadUpDb(): Promise<void> {
  const pending = dbPromise;
  dbPromise = null;
  await pending?.then((db) => db.close()).catch(() => {});
}

// Used by lib/reset.ts (03 §8: deleteDatabase after the push cancel attempt).
export async function deleteQadUpDb(): Promise<void> {
  await closeQadUpDb();
  await deleteDB(DB_NAME);
}
