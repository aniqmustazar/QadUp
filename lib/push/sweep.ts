// sweepReminderData (04 §7, 03 §9, Q-17), called daily by app/api/push/sweep. Moved from functions/src/sweep.ts.
// Deletes occurrences 7 days past expiresAt, expired subscriptions after 30 days,
// rate buckets past expiresAt. Repeatable; the TTL policy may already have removed some of these.
import type { Firestore, Query } from 'firebase-admin/firestore';

const DAY_MS = 86_400_000;

export async function sweepReminderData(db: Firestore, now: Date) {
  const t = now.getTime();
  return {
    occurrences: await deleteAll(db.collection('occurrences').where('expiresAt', '<', new Date(t - 7 * DAY_MS))),
    subscriptions: await deleteAll(db.collection('subscriptions').where('status', '==', 'expired').where('updatedAt', '<', new Date(t - 30 * DAY_MS))),
    rateLimits: await deleteAll(db.collection('rateLimits').where('expiresAt', '<', now)),
  };
}

async function deleteAll(query: Query): Promise<number> {
  let deleted = 0;
  for (;;) {
    const page = await query.limit(400).get();
    if (page.empty) return deleted;
    const batch = query.firestore.batch();
    for (const d of page.docs) batch.delete(d.ref);
    await batch.commit();
    deleted += page.size;
  }
}
