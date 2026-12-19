// ADR-15: reminders turn off on the server when the qada target is reached and back on when it reopens.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRAYERS, type PrayerTarget, type PrayerType } from '@/lib/contracts/qada';
import { targetReached } from '@/lib/qada/progress';

const s = vi.hoisted(() => ({
  counts: {} as Record<string, number>, controls: undefined as { remindersActive: boolean } | undefined,
  plan: undefined as unknown, syncs: [] as unknown[],
}));

vi.mock('@/lib/db/planRepo', () => ({ get: async () => s.plan, remove: async () => { s.plan = undefined; }, StaleRevisionError: class extends Error {} }));
vi.mock('@/lib/db/logRepo', () => ({
  LogNotFoundError: class extends Error {},
  NotLoggableError: class extends Error {},
  activeCounts: async () => s.counts,
  add: async () => { s.counts.subuh++; return 'saved'; },
  undo: async () => { s.counts.subuh--; return 'undone'; },
}));
vi.mock('@/lib/db/pushRepo', () => ({ getPushRecord: async () => ({ controls: s.controls }) }));
vi.mock('@/lib/push/register', () => ({
  syncPushSettings: async (patch: { remindersActive: boolean }) => { s.syncs.push(patch); s.controls = { ...patch }; return { ok: true }; },
}));

const { qadaPort } = await import('@/lib/adapters/live/qada');

const unknown: PrayerTarget = { status: 'unknown', value: null, basis: 'unknown' };
const allUnknown = Object.fromEntries(PRAYERS.map((p) => [p, unknown])) as Record<PrayerType, PrayerTarget>;
const targets = (subuh: number): Record<PrayerType, PrayerTarget> =>
  ({ ...allUnknown, subuh: { status: 'confirmed', value: subuh, basis: 'count_entered' } });
const zero = () => Object.fromEntries(PRAYERS.map((p) => [p, 0]));
const log = () => qadaPort.logCompletion({ completionId: crypto.randomUUID(), prayer: 'subuh', source: 'logPrayer' });

describe('targetReached', () => {
  it('is false with only unknown targets, true once every confirmed type has 0 left', () => {
    const counts = zero() as Record<PrayerType, number>;
    expect(targetReached(allUnknown, counts)).toBe(false);
    expect(targetReached(targets(1), counts)).toBe(false);
    expect(targetReached(targets(1), { ...counts, subuh: 1 })).toBe(true);
    expect(targetReached(targets(1), { ...counts, subuh: 3 })).toBe(true); // extra logs past the target
  });
});

describe('qadaPort reminders-off sync (ADR-15)', () => {
  beforeEach(() => {
    s.counts = zero(); s.controls = undefined; s.syncs = []; s.plan = { targets: targets(2) };
  });

  it('a log that does not reach the target sends nothing', async () => {
    await log();
    expect(s.syncs).toEqual([]);
  });

  it('the log that reaches the target turns reminders off once; further logs send nothing', async () => {
    await log();
    await log();
    expect(s.syncs).toEqual([{ remindersActive: false }]);
    await log();
    expect(s.syncs).toHaveLength(1);
  });

  it('undo below the target turns reminders back on', async () => {
    await log(); await log();
    await qadaPort.undoCompletion('any');
    expect(s.syncs).toEqual([{ remindersActive: false }, { remindersActive: true }]);
  });

  it('without a plan nothing is sent', async () => {
    s.plan = undefined;
    await log(); await log();
    expect(s.syncs).toEqual([]);
  });

  it('a failing sync never fails the log', async () => {
    s.counts.subuh = 1;
    s.controls = { remindersActive: true };
    const bad = vi.spyOn(await import('@/lib/push/register'), 'syncPushSettings').mockRejectedValueOnce(new Error('offline'));
    expect((await log()).ok).toBe(true);
    bad.mockRestore();
  });
});

describe('deletePlan', () => {
  it('turns server reminders off', async () => {
    s.syncs = [];
    expect(await qadaPort.deletePlan()).toEqual({ ok: true, value: undefined });
    expect(s.syncs).toEqual([{ remindersActive: false }]);
  });
});
