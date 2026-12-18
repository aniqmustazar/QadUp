// IndexedDB `pushRegistration` (03 §3.2), one record under PUSH_KEY. Also used as ADR-16's `pendingCancellation`
// (state 'cancelPending' with only subscriptionId and managementToken).
import type { PushSettings } from '@/lib/contracts/schedule';
import { openQadUpDb } from './open';
import { PUSH_KEY, type PushRegistrationRecord } from './schema';

/** Reminder controls the user sets before or while push is on. */
export type PushControls = Pick<PushSettings, 'quietHours' | 'pausedUntil' | 'remindersActive'>;

// TODO(contract): `controls` is not in 03 §3.2 pushRegistration; requested from T0 (schema.ts). IndexedDB keeps it as-is.
export type PushRecord = PushRegistrationRecord & { controls?: PushControls };

export const DEFAULT_CONTROLS: PushControls = { quietHours: null, pausedUntil: null, remindersActive: true };

export const EMPTY_PUSH: PushRecord = {
  subscriptionId: null, managementToken: null, endpointHash: null, settingsRevision: null, state: 'none', lastSyncedAt: null,
};

export async function getPushRecord(): Promise<PushRecord> {
  const rec = await (await openQadUpDb()).get('pushRegistration', PUSH_KEY);
  return (rec as PushRecord | undefined) ?? EMPTY_PUSH;
}

export async function putPushRecord(rec: PushRecord): Promise<void> {
  await (await openQadUpDb()).put('pushRegistration', rec, PUSH_KEY);
}
