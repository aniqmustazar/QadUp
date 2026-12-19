import { describe, expect, it, vi } from 'vitest';
import type { PrayerTarget, PrayerType } from '@/lib/contracts/qada';
import type { ScheduleSlot } from '@/lib/contracts/schedule';
import type { QadaPlanRecord } from '@/lib/db/schema';

// lib/schedule is T2's; this stand-in resolves fixed slots and suspends anchored ones (no timetable).
vi.mock('@/lib/schedule', () => ({
  resolveSlot: (slot: ScheduleSlot, localDate: string) => slot.kind === 'fixed'
    ? { suspended: false, slotId: slot.slotId, kind: 'fixed', localDate, localTime: slot.fixedTime, dueAt: '' }
    : { suspended: true, slotId: slot.slotId, reason: 'coverage_unavailable' },
  nextReminder: () => null,
}));
const { ALL_UNKNOWN, currentPrayer, forecast, nextPrayer, remaining, todayState } = await import('@/lib/qada/progress');

const c = (value: number): PrayerTarget => ({ status: 'confirmed', value, basis: 'count_entered' });
const counts = (o: Partial<Record<PrayerType, number>> = {}) => ({ subuh: 0, zohor: 0, asar: 0, maghrib: 0, isyak: 0, ...o });
const targets = { ...ALL_UNKNOWN, subuh: c(10), isyak: c(4) };
const daily: ScheduleSlot = { slotId: 's1', kind: 'fixed', fixedTime: '21:30', weekdays: [1, 2, 3, 4, 5, 6, 7], prayersPerSlot: 1, active: true };
const morning = new Date('2027-03-01T01:00:00Z'); // 09:00 KL, before the 21:30 slot
const plan = (t = targets, slots: ScheduleSlot[] = [daily]): QadaPlanRecord => ({
  planId: 'p1', revision: 1, targets: t, entries: [], schedule: { slots, nextOverride: null, paused: false },
  zone: null, coverageConfirmedAt: null, updatedAt: '',
});

describe('progress (QAD-05, QAD-06, NAV-01)', () => {
  it('remaining goes 14 → 13 → 14 across log and undo (AT-05)', () => {
    const sum = (r: Record<PrayerType, number | null>) => Object.values(r).reduce<number>((n, v) => n + (v ?? 0), 0);
    expect(sum(remaining(targets, counts()))).toBe(14);
    expect(sum(remaining(targets, counts({ subuh: 1 })))).toBe(13);
    expect(sum(remaining(targets, counts()))).toBe(14);
  });

  it('remaining never goes below 0 when the target is lowered under the logged count', () => {
    expect(remaining({ ...targets, subuh: c(2) }, counts({ subuh: 5 })).subuh).toBe(0);
  });

  it('14 remaining at one fixed slot per day finishes after 14 scheduled days, confirmed portion', () => {
    expect(forecast(targets, counts(), { slots: [daily], paused: false }, null, morning))
      .toEqual({ kind: 'date', finishDate: '2027-03-14', scope: 'confirmedPortion' });
  });

  it('wholly unknown plan: no percentage or date (forecast none)', () => {
    expect(forecast(ALL_UNKNOWN, counts({ asar: 2 }), { slots: [daily], paused: false }, null, morning)).toEqual({ kind: 'none' });
  });

  it('anchored slot without coverage falls back to pace', () => {
    const anchored: ScheduleSlot = { slotId: 's2', kind: 'anchored', anchor: 'maghrib', offsetMinutes: 20, weekdays: [1, 2, 3, 4, 5], prayersPerSlot: 1, active: true };
    expect(forecast(targets, counts(), { slots: [anchored], paused: false }, null, morning))
      .toEqual({ kind: 'pace', scheduledDays: 14, scope: 'confirmedPortion' });
  });

  it('next prayer cycles after the last log, skipping met targets; override wins', () => {
    const t = { subuh: c(5), zohor: c(0), asar: c(5), maghrib: c(5), isyak: c(5) };
    expect(nextPrayer(t, counts(), null, null)).toEqual({ prayer: 'subuh' });
    expect(nextPrayer(t, counts({ subuh: 1 }), 'subuh', null)).toEqual({ prayer: 'asar' });
    expect(nextPrayer(t, counts(), 'subuh', 'isyak')).toEqual({ prayer: 'isyak' });
    expect(nextPrayer(ALL_UNKNOWN, counts(), null, null)).toEqual({ chooseRequired: true });
  });

  it('Today: setup → active → targetReached, unknowns kept visible', () => {
    expect(todayState(undefined, counts(), null, null, morning)).toEqual({ kind: 'setup' });
    const unknownOnly = todayState(undefined, counts({ asar: 1 }), 'asar', null, morning);
    expect(unknownOnly).toMatchObject({ kind: 'active', next: { chooseRequired: true }, plan: { forecast: { kind: 'none' } } });
    expect(todayState(plan(), counts(), null, null, morning)).toMatchObject({ kind: 'active', next: { prayer: 'subuh' } });
    expect(todayState(plan(), counts({ subuh: 10, isyak: 4 }), 'isyak', null, morning))
      .toMatchObject({ kind: 'targetReached', unknownPrayers: ['zohor', 'asar', 'maghrib'] });
  });
});

describe('currentPrayer (Today guide link)', () => {
  const at = (kl: string) => new Date(`2027-03-02T${kl}:00+08:00`);
  it('uses clock times without a timetable', () => {
    expect(currentPrayer(null, at('03:00'))).toBe('isyak');
    expect(currentPrayer(null, at('06:00'))).toBe('subuh');
    expect(currentPrayer(null, at('09:00'))).toBe('zohor');
    expect(currentPrayer(null, at('17:00'))).toBe('asar');
    expect(currentPrayer(null, at('21:00'))).toBe('isyak');
  });
  it('prefers the timetable day when there is one', () => {
    const day = { imsak: '05:40', subuh: '05:50', syuruk: '07:00', zohor: '13:10', asar: '16:20', maghrib: '19:15', isyak: '19:30' };
    expect(currentPrayer({ days: { '2027-03-02': day } } as never, at('19:40'))).toBe('isyak');
  });
});
