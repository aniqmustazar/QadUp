// REM-01, REM-02 (AT-07 unit layer). Depends on T1's lib/clock (localDate/localTime in Asia/Kuala_Lumpur).
import { describe, expect, it } from 'vitest';
import type { ScheduleSlot, TimetableSnapshot } from '@/lib/contracts/schedule';
import {
  isInQuietHours, localToUtc, nextEligibleDate, nextReminder, resolveSlot, timetableAvailability,
} from '@/lib/schedule';

// FICTIONAL test values, not JAKIM data. Real times come only from the verified e-Solat snapshot (G-01).
const row = { imsak: '05:50', subuh: '06:00', syuruk: '07:10', zohor: '13:20', asar: '16:40', maghrib: '19:27', isyak: '20:58' };
const tt: TimetableSnapshot = {
  zone: 'WLY01', version: 'WLY01-2027.vTEST',
  source: { publisher: 'JAKIM e-Solat', url: 'https://www.e-solat.gov.my/', importedAt: '2026-12-01T00:00:00Z', verifiedAt: '2026-12-10T00:00:00Z', verifiedBy: 'test' },
  coveredFrom: '2027-03-01', coveredTo: '2027-03-03',
  days: { '2027-03-01': row, '2027-03-02': row, '2027-03-03': row },
};
const everyDay = [1, 2, 3, 4, 5, 6, 7];
const slot = (s: Partial<ScheduleSlot> & Pick<ScheduleSlot, 'slotId' | 'kind'>): ScheduleSlot =>
  ({ weekdays: everyDay, prayersPerSlot: 1, active: true, ...s });

const maghrib20 = slot({ slotId: 's1', kind: 'anchored', anchor: 'maghrib', offsetMinutes: 20 });
const isyakPrep = slot({ slotId: 's2', kind: 'prep', anchor: 'isyak', offsetMinutes: -15 });
const fixed2130 = slot({ slotId: 's3', kind: 'fixed', fixedTime: '21:30' });

describe('resolveSlot', () => {
  it('Maghrib + 20 resolves to 19:47 local = 11:47 UTC', () => {
    expect(resolveSlot(maghrib20, '2027-03-02', tt)).toEqual({
      suspended: false, slotId: 's1', kind: 'anchored', localDate: '2027-03-02', localTime: '19:47', dueAt: '2027-03-02T11:47:00.000Z',
    });
  });

  it('Isyak − 15 prep resolves to 20:43 local', () => {
    const r = resolveSlot(isyakPrep, '2027-03-02', tt);
    expect(r).toMatchObject({ suspended: false, localTime: '20:43', dueAt: '2027-03-02T12:43:00.000Z' });
  });

  it('fixed 21:30 resolves to 13:30 UTC even without a timetable', () => {
    expect(resolveSlot(fixed2130, '2030-01-01', null)).toMatchObject({ suspended: false, localTime: '21:30', dueAt: '2030-01-01T13:30:00.000Z' });
  });

  it('out-of-coverage date suspends anchored and prep slots but not fixed', () => {
    expect(resolveSlot(maghrib20, '2027-03-04', tt)).toEqual({ suspended: true, slotId: 's1', reason: 'coverage_unavailable' });
    expect(resolveSlot(isyakPrep, '2027-02-28', tt).suspended).toBe(true);
    expect(resolveSlot(fixed2130, '2027-03-04', tt).suspended).toBe(false);
  });

  it('unverified snapshot or missing row suspends anchored slots', () => {
    const unverified = { ...tt, source: { ...tt.source, verifiedAt: null } };
    expect(resolveSlot(maghrib20, '2027-03-02', unverified).suspended).toBe(true);
    const gap = { ...tt, days: { '2027-03-01': row } };
    expect(resolveSlot(maghrib20, '2027-03-02', gap).suspended).toBe(true);
  });

  it('Isyak + 240 crosses midnight onto the next local date', () => {
    const late = slot({ slotId: 's4', kind: 'anchored', anchor: 'isyak', offsetMinutes: 240 });
    expect(resolveSlot(late, '2027-03-02', tt)).toMatchObject({ localDate: '2027-03-03', localTime: '00:58', dueAt: '2027-03-02T16:58:00.000Z' });
  });
});

describe('localToUtc', () => {
  it('23:30 local stays on the same UTC date (15:30Z)', () => {
    expect(localToUtc('2027-03-02', '23:30')).toBe('2027-03-02T15:30:00.000Z');
  });
  it('00:30 local is the previous UTC date', () => {
    expect(localToUtc('2027-03-02', '00:30')).toBe('2027-03-01T16:30:00.000Z');
  });
});

describe('timetableAvailability', () => {
  const opts = { zone: 'WLY01' as const, coverageConfirmed: true, localDate: '2027-03-02' };
  it('covered inside the range', () => {
    expect(timetableAvailability(tt, opts)).toEqual({ status: 'covered', zone: 'WLY01', version: 'WLY01-2027.vTEST', coveredTo: '2027-03-03' });
  });
  it('notConfirmed before the user confirms', () => {
    expect(timetableAvailability(tt, { ...opts, coverageConfirmed: false }).status).toBe('notConfirmed');
  });
  it('zoneMismatch when the user said WLY01 does not cover them', () => {
    expect(timetableAvailability(tt, { ...opts, zone: null }).status).toBe('zoneMismatch');
  });
  it('expired after coveredTo, missing with no snapshot or unverified', () => {
    expect(timetableAvailability(tt, { ...opts, localDate: '2027-03-04' }).status).toBe('expired');
    expect(timetableAvailability(null, opts).status).toBe('missing');
    expect(timetableAvailability({ ...tt, source: { ...tt.source, verifiedAt: null } }, opts).status).toBe('missing');
  });
});

describe('nextEligibleDate', () => {
  it('skips to the next weekend day for a weekend-only slot', () => {
    // 2027-03-02 is a Tuesday; ISO 6 = Saturday 2027-03-06.
    expect(nextEligibleDate({ ...fixed2130, weekdays: [6, 7] }, '2027-03-02')).toBe('2027-03-06');
  });
  it('returns the same date when it is eligible', () => {
    expect(nextEligibleDate(fixed2130, '2027-03-02')).toBe('2027-03-02');
  });
});

describe('isInQuietHours', () => {
  it('null or empty window is never quiet', () => {
    expect(isInQuietHours('23:00', null)).toBe(false);
    expect(isInQuietHours('23:00', { start: '22:00', end: '22:00' })).toBe(false);
  });
  it('window wrapping midnight: 22:00–06:00', () => {
    const q = { start: '22:00', end: '06:00' };
    expect(isInQuietHours('22:00', q)).toBe(true);
    expect(isInQuietHours('03:00', q)).toBe(true);
    expect(isInQuietHours('06:00', q)).toBe(false);
    expect(isInQuietHours('21:59', q)).toBe(false);
  });
  it('same-day window: 13:00–14:00', () => {
    expect(isInQuietHours('13:30', { start: '13:00', end: '14:00' })).toBe(true);
    expect(isInQuietHours('14:00', { start: '13:00', end: '14:00' })).toBe(false);
  });
});

describe('nextReminder', () => {
  it('picks the earliest upcoming slot after now', () => {
    const now = new Date('2027-03-02T11:00:00Z'); // 19:00 local
    expect(nextReminder([fixed2130, isyakPrep, maghrib20], tt, now))
      .toEqual({ slotId: 's1', kind: 'anchored', localDate: '2027-03-02', localTime: '19:47', suspended: false });
  });

  it('prep already passed today → next day prep', () => {
    const now = new Date('2027-03-02T13:00:00Z'); // 21:00 local
    expect(nextReminder([isyakPrep], tt, now)).toMatchObject({ localDate: '2027-03-03', localTime: '20:43' });
  });

  it('ignores inactive slots', () => {
    const now = new Date('2027-03-02T11:00:00Z');
    expect(nextReminder([{ ...maghrib20, active: false }, fixed2130], tt, now)).toMatchObject({ slotId: 's3', localTime: '21:30' });
  });

  it('only suspended slots → suspended reminder with no time', () => {
    const now = new Date('2027-06-01T00:00:00Z');
    expect(nextReminder([maghrib20], tt, now)).toEqual({ slotId: 's1', kind: 'anchored', localDate: '2027-06-01', localTime: '', suspended: true });
  });

  it('no active slots → null', () => {
    expect(nextReminder([], tt, new Date('2027-03-02T00:00:00Z'))).toBeNull();
  });
});
