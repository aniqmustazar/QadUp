// IndexedDB `pushRegistration` (03 §3.2), one record under PUSH_KEY. Also used as ADR-16's `pendingCancellation`
// (state 'cancelPending' with only subscriptionId and managementToken).
import { openQadUpDb } from './open';
import { PUSH_KEY, type PushRegistrationRecord } from './schema';

/** Reminder controls the user sets before or while push is on. */
export type PushControls = NonNullable<PushRegistrationRecord['controls']>;

export type PushRecord = PushRegistrationRecord;

export const DEFAULT_CONTROLS: PushControls = { quietHours: null, pausedUntil: null, remindersActive: true };

export const EMPTY_PUSH: PushRecord = {
  subscriptionId: null, managementToken: null, endpointHash: null, settingsRevision: null, state: 'none', lastSyncedAt: null,
};

export async function getPushRecord(): Promise<PushRecord> {
  return (await (await openQadUpDb()).get('pushRegistration', PUSH_KEY)) ?? EMPTY_PUSH;
}

export async function putPushRecord(rec: PushRecord): Promise<void> {
  await (await openQadUpDb()).put('pushRegistration', rec, PUSH_KEY);
}
