import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PRAYERS, type PrayerTarget, type PrayerType } from '@/lib/contracts/qada';
import * as logRepo from '@/lib/db/logRepo';
import * as planRepo from '@/lib/db/planRepo';
import { openQadUpDb } from '@/lib/db/open';

const now = new Date('2027-03-02T11:52:10Z');
const input = { completionId: '7f6c1d0e-3b0a-4d7e-9a51-2c1f00000001', prayer: 'subuh' as const, source: 'guide' as const };
const unknown: PrayerTarget = { status: 'unknown', value: null, basis: 'unknown' };
const confirmed = (value: number): PrayerTarget => ({ status: 'confirmed', value, basis: 'count_entered' });
// A plan with Subuh 5, Zohor 0 (in the form but not in the plan), the rest unknown.
const targets = { ...Object.fromEntries(PRAYERS.map((p) => [p, unknown])), subuh: confirmed(5), zohor: confirmed(0) } as Record<PrayerType, PrayerTarget>;
const reason = (p: Promise<unknown>) => p.then(() => 'saved', (e: logRepo.NotLoggableError) => e.reason);

beforeEach(async () => {
  await planRepo.remove();
  await planRepo.confirm({ draftId: 'd', baseRevision: (await planRepo.get())?.revision ?? null, entries: [] }, targets, now);
});

describe('logRepo (QAD-08, AT-05)', () => {
  it('double add with the same completionId gives one entry (saved, then alreadySaved)', async () => {
    expect(await logRepo.add(input, now)).toBe('saved');
    expect(await logRepo.add(input, now)).toBe('alreadySaved');
    expect(await logRepo.list()).toHaveLength(1);
    expect((await logRepo.activeCounts()).subuh).toBe(1);
  });

  it('undo marks the entry undone, keeps it, and is idempotent', async () => {
    await logRepo.add(input, now);
    expect(await logRepo.undo(input.completionId, now)).toBe('undone');
    expect(await logRepo.undo(input.completionId, now)).toBe('alreadyUndone');
    expect((await logRepo.activeCounts()).subuh).toBe(0);
    expect((await logRepo.list())[0]).toMatchObject({ state: 'undone', localDate: '2027-03-02' });
  });
});

describe('only planned prayers can be logged (item 7)', () => {
  it('rejects a prayer with target 0 or unknown, and any log without a plan', async () => {
    expect(await reason(logRepo.add({ ...input, prayer: 'zohor' }, now))).toBe('not_in_plan');
    expect(await reason(logRepo.add({ ...input, prayer: 'asar' }, now))).toBe('not_in_plan');
    await planRepo.remove();
    expect(await reason(logRepo.add(input, now))).toBe('no_plan');
    expect(await logRepo.list()).toEqual([]);
  });

  it('a batch counts as n, cannot exceed what is left, and one undo restores all of it', async () => {
    expect(await reason(logRepo.add({ ...input, count: 6 }, now))).toBe('over_remaining');
    expect(await reason(logRepo.add({ ...input, count: 0 }, now))).toBe('over_remaining');
    expect(await logRepo.add({ ...input, count: 3 }, now)).toBe('saved');
    expect((await logRepo.activeCounts()).subuh).toBe(3);
    expect(await reason(logRepo.add({ ...input, completionId: 'b', count: 3 }, now))).toBe('over_remaining');
    expect(await logRepo.add({ ...input, completionId: 'c', count: 2 }, now)).toBe('saved');
    expect(await reason(logRepo.add({ ...input, completionId: 'd' }, now))).toBe('nothing_remaining');
    await logRepo.undo(input.completionId, now);
    expect((await logRepo.activeCounts()).subuh).toBe(2);
    expect(await logRepo.list()).toContainEqual(expect.objectContaining({ completionId: 'c', count: 2, recordedAt: now.toISOString(), source: 'guide' }));
  });

  it('entries saved before batches (no count field) still count as 1', async () => {
    const db = await openQadUpDb();
    await db.put('qadaLog', { completionId: 'old', prayer: 'subuh', source: 'logPrayer', localDate: '2027-03-01', recordedAt: '2027-03-01T01:00:00.000Z', state: 'active' });
    expect((await logRepo.activeCounts()).subuh).toBe(1);
    expect(await reason(logRepo.add({ ...input, count: 5 }, now))).toBe('over_remaining');
    expect(await logRepo.add({ ...input, count: 4 }, now)).toBe('saved');
  });
});

describe('plan restart and delete', () => {
  it('undoAll zeroes progress but keeps history; remove clears plan and logs', async () => {
    await logRepo.add({ ...input, completionId: crypto.randomUUID() }, now);
    await logRepo.undoAll(now);
    expect(Object.values(await logRepo.activeCounts()).every((n) => n === 0)).toBe(true);
    expect((await logRepo.list()).length).toBeGreaterThan(0);
    await planRepo.remove();
    expect(await planRepo.get()).toBeUndefined();
    expect(await logRepo.list()).toEqual([]);
  });
});
