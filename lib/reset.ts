// clearLocalData (QUAL-02, ADR-16, 05 §11): cancel push → wipe IndexedDB → keep pendingCancellation if the cancel failed.
// Signature fixed by T0; T1's settings adapter delegates here. The UI reloads afterwards to reset tab memory.
import type { ClearLocalDataResult } from '@/lib/ports';
import { deleteQadUpDb } from '@/lib/db/open';
import { EMPTY_PUSH, getPushRecord, putPushRecord } from '@/lib/db/pushRepo';
import { deleteSubscription, unsubscribeBrowser } from '@/lib/push/register';

export async function clearLocalData(): Promise<ClearLocalDataResult> {
  const rec = await getPushRecord().catch(() => EMPTY_PUSH);
  let push: ClearLocalDataResult['push'] = rec.subscriptionId && rec.managementToken ? await deleteSubscription(rec) : 'none';
  await unsubscribeBrowser().catch(() => {});             // the endpoint then answers 410, so the worker expires it anyway

  let local: ClearLocalDataResult['local'] = 'cleared';
  try { await deleteQadUpDb(); } catch { local = 'failed'; }

  if (push === 'pending') {
    // Minimal record, no personal data: subscription ID and token only, retried on next load.
    try {
      await putPushRecord({ ...EMPTY_PUSH, subscriptionId: rec.subscriptionId, managementToken: rec.managementToken, state: 'cancelPending' });
    } catch { push = 'failed'; }                           // without the token no retry is possible
  }
  return { local, push };
}

/** Retries a cancellation left by a failed reset. Called by the reminders adapter on load. */
export async function retryPendingCancellation(): Promise<void> {
  const rec = await getPushRecord();
  if (rec.state !== 'cancelPending') return;
  if ((await deleteSubscription(rec)) !== 'pending') await putPushRecord(EMPTY_PUSH);   // cancelled, or token rejected for good
}
