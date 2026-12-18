// Saved Tanya threads (TAN-07, 03 §3.3, ADR-12). One transaction per write; thread delete removes its messages
// in the same transaction. Unsaved threads never reach this module.
import { openQadUpDb } from './open';
import type { TanyaMessageRecord, TanyaThreadRecord } from './schema';

const STORES = ['tanyaThreads', 'tanyaMessages'] as const;
const threadRange = (threadId: string) => IDBKeyRange.bound([threadId, -Infinity], [threadId, Infinity]);

/** Newest activity first. */
export async function listThreads(): Promise<TanyaThreadRecord[]> {
  return (await (await openQadUpDb()).getAllFromIndex('tanyaThreads', 'byLastActivity')).reverse();
}

export async function getThread(threadId: string): Promise<{ thread: TanyaThreadRecord; messages: TanyaMessageRecord[] } | null> {
  const db = await openQadUpDb();
  const tx = db.transaction(STORES, 'readonly');
  const [thread, messages] = await Promise.all([
    tx.objectStore('tanyaThreads').get(threadId),
    tx.objectStore('tanyaMessages').index('byThreadSeq').getAll(threadRange(threadId)),
  ]);
  await tx.done;
  return thread ? { thread, messages } : null;
}

/** Upserts the thread and messages together; a retry with the same messageId replaces, never duplicates. */
export async function putMessages(thread: TanyaThreadRecord, messages: TanyaMessageRecord[]): Promise<void> {
  const tx = (await openQadUpDb()).transaction(STORES, 'readwrite');
  await Promise.all([tx.objectStore('tanyaThreads').put(thread), ...messages.map((m) => tx.objectStore('tanyaMessages').put(m)), tx.done]);
}

export async function deleteThread(threadId: string): Promise<void> {
  const tx = (await openQadUpDb()).transaction(STORES, 'readwrite');
  const keys = await tx.objectStore('tanyaMessages').index('byThreadSeq').getAllKeys(threadRange(threadId));
  await Promise.all([tx.objectStore('tanyaThreads').delete(threadId), ...keys.map((k) => tx.objectStore('tanyaMessages').delete(k)), tx.done]);
}

export async function clearAll(): Promise<void> {
  const tx = (await openQadUpDb()).transaction(STORES, 'readwrite');
  await Promise.all([tx.objectStore('tanyaThreads').clear(), tx.objectStore('tanyaMessages').clear(), tx.done]);
}
