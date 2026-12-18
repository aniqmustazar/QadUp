import { describe, expect, it } from 'vitest';
import { PRAYERS, type EstimateEntry, type PrayerType } from '@/lib/contracts/qada';
import { estimate } from '@/lib/qada/estimate';

const draft = (entries: EstimateEntry[]) => ({ draftId: 'd1', baseRevision: null, entries });
const approx = (years: number, excludedDayCount = 0): EstimateEntry => ({
  kind: 'period', mode: 'approx', from: null, to: null, years, extraDays: 0, daysPerYear: 365,
  prayers: [...PRAYERS], pattern: 'all', weekdays: [], exclusions: { dates: [], excludedDayCount, prayers: [...PRAYERS] },
});
const dated = (from: string, to: string, prayers: PrayerType[], extra: Partial<EstimateEntry> = {}): EstimateEntry => ({
  kind: 'period', mode: 'dates', from, to, years: null, extraDays: null, daysPerYear: 365,
  prayers, pattern: 'all', weekdays: [], exclusions: { dates: [], excludedDayCount: 0, prayers: [] }, ...extra,
} as EstimateEntry);
const count = (prayer: PrayerType, value: number | null): EstimateEntry => ({ kind: 'count', prayer, value });

describe('estimate (QAD-01–04, AT-03)', () => {
  it('5 approximate years of all five gives 9,125', () => {
    const r = estimate(draft([approx(5)]));
    expect(r.total).toBe(9125);
    expect(r.perPrayer.subuh).toEqual({ status: 'confirmed', value: 1825, basis: 'estimate' });
    expect(r.scope).toBe('all');
  });

  it('excluding 10 days for all five gives 9,075', () => {
    const r = estimate(draft([approx(5, 10)]));
    expect(r.total).toBe(9075);
    expect(r.exclusions).toBe(10);
  });

  it('presets 1/2/3/10 years give 1,825 / 3,650 / 5,475 / 18,250', () => {
    expect([1, 2, 3, 10].map((y) => estimate(draft([approx(y)])).total)).toEqual([1825, 3650, 5475, 18250]);
  });

  it('28 Feb–1 Mar 2024 counts 3 days (leap day); 2023 counts 2', () => {
    expect(estimate(draft([dated('2024-02-28', '2024-03-01', ['subuh'])])).perPrayer.subuh.value).toBe(3);
    expect(estimate(draft([dated('2023-02-28', '2023-03-01', ['subuh'])])).perPrayer.subuh.value).toBe(2);
  });

  it('two Mon–Fri weeks of Subuh give 10', () => {
    const r = estimate(draft([dated('2027-03-01', '2027-03-14', ['subuh'], { pattern: 'weekdays' })]));
    expect(r.perPrayer.subuh.value).toBe(10);
  });

  it('zero is confirmed, blank and not-sure stay unknown (never 0)', () => {
    const r = estimate(draft([count('subuh', 10), count('zohor', 0), count('maghrib', null), count('isyak', 4)]));
    expect(r.perPrayer.zohor).toEqual({ status: 'confirmed', value: 0, basis: 'count_entered' });
    expect(r.perPrayer.asar).toEqual({ status: 'unknown', value: null, basis: 'unknown' });
    expect(r.perPrayer.maghrib).toEqual({ status: 'unknown', value: null, basis: 'unknown' });
    expect(r.total).toBe(14);
    expect(r.scope).toBe('confirmedPortion');
  });

  it('rejects 1.5 and -1 as blocking invalid_count', () => {
    const r = estimate(draft([count('subuh', 1.5), count('zohor', -1)]));
    expect(r.issues.filter((i) => i.code === 'invalid_count' && i.blocking)).toHaveLength(2);
    expect(r.perPrayer.subuh.status).toBe('unknown');
  });

  it('reversed dates and out-of-range exclusions block', () => {
    expect(estimate(draft([dated('2024-03-02', '2024-03-01', ['subuh'])])).issues[0]).toMatchObject({ code: 'reversed_dates', blocking: true });
    const out = dated('2024-03-01', '2024-03-05', ['subuh'], { exclusions: { dates: ['2024-04-01'], excludedDayCount: 0, prayers: [] } } as Partial<EstimateEntry>);
    expect(estimate(draft([out])).issues[0]).toMatchObject({ code: 'exclusion_out_of_range', blocking: true });
  });

  it('overlapping Subuh periods block; adjacent ones do not', () => {
    const overlap = estimate(draft([dated('2027-03-01', '2027-03-10', ['subuh']), dated('2027-03-08', '2027-03-12', ['subuh'])]));
    expect(overlap.issues).toContainEqual(expect.objectContaining({ code: 'overlap_same_type', prayer: 'subuh', blocking: true }));
    const adjacent = estimate(draft([dated('2027-03-01', '2027-03-07', ['subuh']), dated('2027-03-08', '2027-03-12', ['subuh'])]));
    expect(adjacent.issues).toEqual([]);
  });

  it('a count beside a period for the same prayer is a non-blocking duplicate note', () => {
    const r = estimate(draft([count('subuh', 3), dated('2027-03-01', '2027-03-02', ['subuh'])]));
    expect(r.issues).toEqual([{ code: 'possible_duplicate_count_and_period', prayer: 'subuh', blocking: false }]);
    expect(r.perPrayer.subuh.value).toBe(5);
  });
});
