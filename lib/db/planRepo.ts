// QAD-04/QAD-05: the single `current` plan record. One readwrite transaction per mutation (03 §8).
import type { PrayerTarget, PrayerType, QadaDraft } from '@/lib/contracts/qada';
import type { ScheduleSlot } from '@/lib/contracts/schedule';
import { openQadUpDb } from './open';
import { PLAN_KEY, type QadaPlanRecord } from './schema';

/** Another tab saved first (ADR-18): the caller reloads and keeps its draft. */
export class StaleRevisionError extends Error {
  constructor() { super('stale_revision'); this.name = 'StaleRevisionError'; }
}

export async function get(): Promise<QadaPlanRecord | undefined> {
  return (await openQadUpDb()).get('qadaPlan', PLAN_KEY);
}

/** Save the confirmed draft as revision n+1 and delete its mirror, atomically. Schedule and coverage are kept. */
export async function confirm(draft: QadaDraft, targets: Record<PrayerType, PrayerTarget>, now: Date): Promise<QadaPlanRecord> {
  const tx = (await openQadUpDb()).transaction(['qadaPlan', 'drafts'], 'readwrite');
  const plans = tx.objectStore('qadaPlan');
  const cur = await plans.get(PLAN_KEY);
  if ((cur?.revision ?? null) !== draft.baseRevision) throw new StaleRevisionError();
  const next: QadaPlanRecord = {
    planId: cur?.planId ?? crypto.randomUUID(),
    revision: (cur?.revision ?? 0) + 1,
    targets,
    entries: draft.entries,
    schedule: cur?.schedule ?? { slots: [], nextOverride: null, paused: false },
    zone: cur?.zone ?? null,
    coverageConfirmedAt: cur?.coverageConfirmedAt ?? null,
    updatedAt: now.toISOString(),
  };
  await plans.put(next, PLAN_KEY);
  await tx.objectStore('drafts').delete(draft.draftId);
  await tx.done;
  return next;
}

export async function updateSchedule(slots: ScheduleSlot[], baseRevision: number, now: Date): Promise<QadaPlanRecord> {
  const tx = (await openQadUpDb()).transaction('qadaPlan', 'readwrite');
  const cur = await tx.store.get(PLAN_KEY);
  if (!cur || cur.revision !== baseRevision) throw new StaleRevisionError();
  const next = { ...cur, revision: cur.revision + 1, schedule: { ...cur.schedule, slots }, updatedAt: now.toISOString() };
  await tx.store.put(next, PLAN_KEY);
  await tx.done;
  return next;
}

/** Manual next-prayer choice. Not a plan edit, so no revision bump. Returns undefined when there is no plan. */
export async function setNextOverride(prayer: PrayerType | null): Promise<QadaPlanRecord | undefined> {
  const tx = (await openQadUpDb()).transaction('qadaPlan', 'readwrite');
  const cur = await tx.store.get(PLAN_KEY);
  if (!cur) return undefined;
  const next = { ...cur, schedule: { ...cur.schedule, nextOverride: prayer } };
  await tx.store.put(next, PLAN_KEY);
  await tx.done;
  return next;
}

/** REM-01 WLY01 confirmation. Not a plan edit, so no revision bump. Returns undefined when there is no plan. */
export async function confirmCoverage(zone: 'WLY01', now: Date): Promise<QadaPlanRecord | undefined> {
  const tx = (await openQadUpDb()).transaction('qadaPlan', 'readwrite');
  const cur = await tx.store.get(PLAN_KEY);
  if (!cur) return undefined;
  const at = now.toISOString();
  const next = { ...cur, zone, coverageConfirmedAt: at, updatedAt: at };
  await tx.store.put(next, PLAN_KEY);
  await tx.done;
  return next;
}

/** Plan delete: the plan and every log entry go in one transaction, so no orphan logs remain. */
export async function remove(): Promise<void> {
  const tx = (await openQadUpDb()).transaction(['qadaPlan', 'qadaLog'], 'readwrite');
  await Promise.all([tx.objectStore('qadaPlan').delete(PLAN_KEY), tx.objectStore('qadaLog').clear(), tx.done]);
}
