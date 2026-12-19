// Needs the `fake-indexeddb` dev dependency (requested from T0); not installed yet.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import * as logRepo from '@/lib/db/logRepo';

const now = new Date('2027-03-02T11:52:10Z');
const input = { completionId: '7f6c1d0e-3b0a-4d7e-9a51-2c1f00000001', prayer: 'subuh' as const, source: 'guide' as const };

describe('logRepo (QAD-08, AT-05)', () => {
  it('double add with the same completionId gives one entry (saved, then alreadySaved)', async () => {
    expect(await logRepo.add(input, now)).toBe('saved');
    expect(await logRepo.add(input, now)).toBe('alreadySaved');
    expect(await logRepo.list()).toHaveLength(1);
    expect((await logRepo.activeCounts()).subuh).toBe(1);
  });

  it('undo marks the entry undone, keeps it, and is idempotent', async () => {
    expect(await logRepo.undo(input.completionId, now)).toBe('undone');
    expect(await logRepo.undo(input.completionId, now)).toBe('alreadyUndone');
    expect((await logRepo.activeCounts()).subuh).toBe(0);
    expect((await logRepo.list())[0]).toMatchObject({ state: 'undone', localDate: '2027-03-02' });
  });
});

describe('plan restart and delete', () => {
  it('undoAll zeroes progress but keeps history; remove clears plan and logs', async () => {
    const planRepo = await import('@/lib/db/planRepo');
    await logRepo.add({ ...input, completionId: crypto.randomUUID(), prayer: 'asar' }, now);
    await planRepo.confirm({ draftId: 'd', baseRevision: null, entries: [] }, {} as never, now);
    await logRepo.undoAll(now);
    expect(Object.values(await logRepo.activeCounts()).every((n) => n === 0)).toBe(true);
    expect((await logRepo.list()).length).toBeGreaterThan(0);
    await planRepo.remove();
    expect(await planRepo.get()).toBeUndefined();
    expect(await logRepo.list()).toEqual([]);
  });
});
