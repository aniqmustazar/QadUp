// Live ReminderPort (REM-01–REM-04). The in-app schedule never depends on push state.
import type { Result } from '@/lib/contracts/common';
import type { PushState, ReminderState } from '@/lib/contracts/schedule';
import { localDate, systemClock } from '@/lib/clock';
import { openQadUpDb } from '@/lib/db/open';
import { DEFAULT_CONTROLS, getPushRecord, type PushControls, type PushRecord } from '@/lib/db/pushRepo';
import { PLAN_KEY } from '@/lib/db/schema';
import { disable, enable, pushSupported, readLocal, snooze, syncPushSettings } from '@/lib/push/register';
import { retryPendingCancellation } from '@/lib/reset';
import { nextReminder, timetableAvailability } from '@/lib/schedule';
import type { ReminderPort } from '@/lib/ports';

function localError(e: unknown): Result<never> {
  const quota = (e as DOMException)?.name === 'QuotaExceededError';
  return { ok: false, error: { category: quota ? 'local_quota_exceeded' : 'local_write_failed', retryable: !quota, messageKey: quota ? 'error.localQuotaExceeded' : 'error.localWriteFailed' } };
}

/** The true state: browser support and permission win over what was stored. */
function pushState(rec: PushRecord, controls: PushControls, now: Date): PushState {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (rec.state === 'denied') return 'none';             // permission was reset since
  if (rec.state === 'active' && controls.pausedUntil && new Date(controls.pausedUntil) > now) return 'paused';
  return rec.state;
}

async function getReminderState(): Promise<Result<ReminderState>> {
  try {
    await retryPendingCancellation().catch(() => {});      // offline: stays pending for the next load
    const [rec, local] = await Promise.all([getPushRecord(), readLocal()]);
    const now = systemClock.now();
    const timetable = timetableAvailability(local.timetable, {
      zone: local.plan?.zone ?? null, coverageConfirmed: !!local.plan?.coverageConfirmedAt, localDate: localDate(now),
    });
    const covered = timetable.status === 'covered';
    const slots = local.plan?.schedule.slots ?? [];
    const controls = { ...DEFAULT_CONTROLS, ...rec.controls };
    return {
      ok: true,
      value: {
        timetable, slots,
        next: nextReminder(slots, covered ? local.timetable : null, now),
        suspendedSlots: covered ? [] : slots.filter((s) => s.active && s.kind !== 'fixed').map((s) => s.slotId),
        push: pushState(rec, controls, now), quietHours: controls.quietHours, pausedUntil: controls.pausedUntil,
      },
    };
  } catch (e) {
    return localError(e);
  }
}

/** Runs a push action, then returns the fresh state; local IndexedDB errors become local_* results. */
async function thenState(action: () => Promise<Result<unknown>>): Promise<Result<ReminderState>> {
  try {
    const r = await action();
    return r.ok ? getReminderState() : r;
  } catch (e) {
    return localError(e);
  }
}

export const remindersPort: ReminderPort = {
  getReminderState,

  confirmCoverage: (zone) => thenState(async () => {
    // TODO(contract): T1's planRepo owns qadaPlan writes; swap for its coverage setter in Phase C. No revision bump.
    const db = await openQadUpDb();
    const tx = db.transaction('qadaPlan', 'readwrite');
    const plan = await tx.store.get(PLAN_KEY);
    if (!plan) { tx.abort(); await tx.done.catch(() => {}); return { ok: false, error: { category: 'validation_failed', retryable: false, messageKey: 'error.validationFailed' } }; }
    const at = systemClock.now().toISOString();
    await tx.store.put({ ...plan, zone, coverageConfirmedAt: at, updatedAt: at }, PLAN_KEY);
    await tx.done;
    return syncPushSettings();                              // zone and timetable version change on the server too
  }),

  enablePush: () => thenState(enable),
  disablePush: () => thenState(disable),
  snooze: async (slotId, minutes) => { try { return await snooze(slotId, minutes); } catch (e) { return localError(e); } },
  setQuietHours: (quietHours) => thenState(() => syncPushSettings({ quietHours })),
  pause: (pausedUntil) => thenState(() => syncPushSettings({ pausedUntil })),
};
