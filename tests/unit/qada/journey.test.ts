import { describe, expect, it } from 'vitest';
import { BusySchema, RoutineSchema } from '@/lib/contracts/journey';
import { goalFit, historyCounts, knownTotal, planDay, slotsPerWeek, toScheduleSlots, unclearBlocks, weekPlan, weeksOf, weeksToFinish, type Window } from '@/lib/qada/journey';

const none = { subuh: null, zohor: null, asar: null, maghrib: null, isyak: null };
const windows: Window[] = [{ time: '13:30', backup: false }, { time: '20:30', backup: false }, { time: '17:00', backup: true }];
const tuesday = { weekday: 2, start: '08:00', end: '10:00' };

describe('history estimate', () => {
  it('Forms 1–3 = 3 years = 156 weeks; 156 × 3 → 468 Subuh + 468 Isyak; others stay unknown', () => {
    const weeks = weeksOf({ years: 3, months: null, weeks: null });
    expect(weeks).toBe(156);
    const counts = historyCounts(weeks, { ...none, subuh: 3, isyak: 3 });
    expect(counts).toEqual({ subuh: 468, zohor: null, asar: null, maghrib: null, isyak: 468 });
    expect(knownTotal(counts)).toBe(936);
  });
  it('no period → everything unknown', () => {
    expect(historyCounts(weeksOf({ years: null, months: null, weeks: null }), { ...none, subuh: 3 })).toEqual(none);
  });
});

describe('routine and the Monday demo', () => {
  it('class 12:00–14:00 blocks 13:30 (backup 17:00 used); 12:00–13:00 restores 13:30; other days unchanged', () => {
    const before = weekPlan([{ weekday: 1, start: '12:00', end: '14:00' }, tuesday], windows, 15);
    expect(before[0]).toMatchObject({ times: ['17:00', '20:30'], conflicts: [{ time: '13:30', busy: { start: '12:00', end: '14:00' } }] });
    const after = weekPlan([{ weekday: 1, start: '12:00', end: '13:00' }, tuesday], windows, 15);
    expect(after[0]).toEqual({ weekday: 1, times: ['13:30', '20:30'], conflicts: [] });
    expect(after.slice(1)).toEqual(before.slice(1));
  });
  it('the buffer counts: class ending 13:20 + 15 min still blocks 13:30', () => {
    expect(planDay(1, [{ weekday: 1, start: '12:00', end: '13:20' }], windows, 15).conflicts).toHaveLength(1);
  });
  it('without a backup a blocked window is one fewer session', () => {
    const week = weekPlan([{ weekday: 1, start: '12:00', end: '14:00' }], windows.filter((w) => !w.backup), 15);
    expect(week[0].times).toEqual(['20:30']);
    expect(slotsPerWeek(week)).toBe(13);
  });
  it('an unclear cell blocks continuing', () => {
    expect(unclearBlocks(['Fri 14:00 cell'])).toBe(true);
    expect(unclearBlocks([])).toBe(false);
  });
  it('slots group by time across days', () => {
    const slots = toScheduleSlots(weekPlan([], windows, 15), 2);
    expect(slots).toEqual([
      expect.objectContaining({ fixedTime: '13:30', weekdays: [1, 2, 3, 4, 5, 6, 7], prayersPerSlot: 2, kind: 'fixed' }),
      expect.objectContaining({ fixedTime: '20:30', weekdays: [1, 2, 3, 4, 5, 6, 7] }),
    ]);
  });
});

describe('pace', () => {
  it('936 at 18/week → 52 weeks, 36/week → 26 weeks; zero slots → no finish date', () => {
    expect(weeksToFinish(936, 18)).toBe(52);
    expect(weeksToFinish(936, 36)).toBe(26);
    expect(weeksToFinish(936, 0)).toBeNull();
  });
  it('"finish in 6 months" (26 weeks) needs 36/week: fits 14 slots, not 7', () => {
    expect(goalFit(936, 26, 14)).toEqual({ fits: true, perWeek: 36, perSession: 3 });
    expect(goalFit(936, 26, 7)).toEqual({ fits: false, perWeek: 36, shortfall: 8, earliestWeeks: 34 });
    expect(goalFit(936, 26, 0)).toMatchObject({ fits: false, earliestWeeks: null });
  });
});

describe('Zod checks on model output', () => {
  it('rejects reversed intervals, 25:00 and weekday 8', () => {
    expect(BusySchema.safeParse({ weekday: 1, start: '14:00', end: '12:00' }).success).toBe(false);
    expect(BusySchema.safeParse({ weekday: 1, start: '12:00', end: '25:00' }).success).toBe(false);
    expect(BusySchema.safeParse({ weekday: 8, start: '12:00', end: '13:00' }).success).toBe(false);
    expect(RoutineSchema.safeParse({ busy: [{ weekday: 1, start: '12:00', end: '14:00' }], unclearCells: [] }).success).toBe(true);
  });
});
