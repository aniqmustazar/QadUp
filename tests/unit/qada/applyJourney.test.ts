import { describe, expect, it, vi } from 'vitest';
import { createApplier } from '@/lib/qada/applyJourney';

const draft = { draftId: 'd', baseRevision: null, entries: [] };
const slots = [{ slotId: 's', kind: 'fixed' as const, fixedTime: '20:30', weekdays: [1], prayersPerSlot: 1, active: true }];
const fail = (category: string) => ({ ok: false as const, error: { category, retryable: true, messageKey: 'x' } as never });

function port(scheduleFails = 0) {
  let left = scheduleFails;
  return {
    loadToday: vi.fn(async () => ({ ok: true as const, value: { kind: 'active', plan: { revision: 7 } } as never })),
    confirmQadaPlan: vi.fn(async (): Promise<{ ok: boolean; value?: never; error?: never }> => { await new Promise((r) => setTimeout(r, 5)); return { ok: true, value: { revision: 1 } as never }; }),
    updateSchedule: vi.fn(async (_s: unknown, rev: number): Promise<{ ok: boolean; value?: never; error?: never }> => left-- > 0 ? fail('local_write_failed') : { ok: true, value: { revision: rev + 1 } as never }),
  };
}

describe('journey apply', () => {
  it('a double tap saves once', async () => {
    const qada = port();
    const apply = createApplier(qada as never);
    const [a, b] = await Promise.all([apply(draft, slots), apply(draft, slots)]);
    expect(a).toEqual({ stage: 'done' });
    expect(b).toEqual({ stage: 'done' });
    expect(qada.confirmQadaPlan).toHaveBeenCalledTimes(1);
    expect(qada.updateSchedule).toHaveBeenCalledTimes(1);
  });
  it('plan saved, schedule failed → retry repeats only the schedule write', async () => {
    const qada = port(1);
    const apply = createApplier(qada as never);
    expect(await apply(draft, slots)).toMatchObject({ stage: 'schedule' });
    expect(await apply(draft, slots)).toEqual({ stage: 'done' });
    expect(qada.confirmQadaPlan).toHaveBeenCalledTimes(1);
    expect(qada.updateSchedule.mock.calls.map((c) => c[1])).toEqual([1, 1]);
  });
  it('a failed plan write saves nothing and can be retried whole', async () => {
    const qada = port();
    qada.confirmQadaPlan.mockResolvedValueOnce(fail('stale_revision'));
    const apply = createApplier(qada as never);
    expect(await apply(draft, slots)).toMatchObject({ stage: 'plan', error: { category: 'stale_revision' } });
    expect(qada.updateSchedule).not.toHaveBeenCalled();
    expect(await apply(draft, slots)).toEqual({ stage: 'done' });
  });
  it('stale schedule revision → reload the revision for the retry', async () => {
    const qada = port();
    qada.updateSchedule.mockResolvedValueOnce(fail('stale_revision'));
    const apply = createApplier(qada as never);
    expect(await apply(draft, slots)).toMatchObject({ stage: 'schedule' });
    await apply(draft, slots);
    expect(qada.updateSchedule.mock.calls[1][1]).toBe(7);
  });
});
