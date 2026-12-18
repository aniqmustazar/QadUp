// QAD-01–QAD-04: pure estimate of the draft (04 §3). No IndexedDB, no clock.
import { PRAYERS, type EstimateEntry, type EstimateIssue, type EstimateResult, type PrayerTarget, type PrayerType, type QadaDraft } from '@/lib/contracts/qada';
import { dayNumber, isoWeekday } from '@/lib/clock';

export const MAX_COUNT = 100_000; // QAD-01 upper bound (Proposed), guards typos

type Period = Extract<EstimateEntry, { kind: 'period' }>;

const isCount = (n: number | null, min = 0, max = MAX_COUNT) => n !== null && Number.isInteger(n) && n >= min && n <= max;

function patternDays(p: Period): number[] {
  if (p.pattern === 'all') return [1, 2, 3, 4, 5, 6, 7];
  if (p.pattern === 'weekdays') return [1, 2, 3, 4, 5];
  return p.weekdays;
}

/** Eligible days of one period before exclusions, and the days left per prayer after them. */
function periodDays(p: Period, i: number, issues: EstimateIssue[]): { eligible: number; excluded: number; perPrayer: Map<PrayerType, number> } | null {
  const days = new Set(patternDays(p));
  const excludedFor = new Set(p.exclusions.prayers.length ? p.exclusions.prayers : p.prayers); // empty = whole period
  const excludedCount = p.exclusions.excludedDayCount ?? 0;
  if (!isCount(excludedCount)) { issues.push({ code: 'invalid_count', entryIndex: i, blocking: true }); return null; }

  let eligible: number;
  let excludedByDate = 0;
  if (p.mode === 'dates') {
    const from = dayNumber(p.from ?? ''), to = dayNumber(p.to ?? '');
    // shortcut: a missing or impossible date reports as invalid_count (no dedicated code in 04 §3); add one if the UI needs distinct copy.
    if (Number.isNaN(from) || Number.isNaN(to)) { issues.push({ code: 'invalid_count', entryIndex: i, blocking: true }); return null; }
    if (from > to) { issues.push({ code: 'reversed_dates', entryIndex: i, blocking: true }); return null; }
    const excludedDates = new Set<number>();
    for (const d of p.exclusions.dates) {
      const n = dayNumber(d);
      if (Number.isNaN(n) || n < from || n > to) { issues.push({ code: 'exclusion_out_of_range', entryIndex: i, blocking: true }); return null; }
      excludedDates.add(n);
    }
    eligible = 0;
    for (let n = from; n <= to; n++) {
      if (!days.has(isoWeekday(n))) continue;
      eligible++;
      if (excludedDates.has(n)) excludedByDate++; // pattern applies before exclusions (03 §5)
    }
  } else {
    const ok = isCount(p.years ?? 0) && isCount(p.extraDays ?? 0) && isCount(p.daysPerYear, 1, 366)
      && (p.years !== null || p.extraDays !== null);
    if (!ok) { issues.push({ code: 'invalid_count', entryIndex: i, blocking: true }); return null; }
    const total = (p.years ?? 0) * p.daysPerYear + (p.extraDays ?? 0);
    eligible = Math.floor(total * days.size / 7); // "days per week" helper (Proposed); 'all' keeps total
  }

  const excluded = excludedByDate + excludedCount;
  if (excluded > eligible) { issues.push({ code: 'exclusion_out_of_range', entryIndex: i, blocking: true }); return null; }
  const perPrayer = new Map<PrayerType, number>();
  for (const prayer of p.prayers) perPrayer.set(prayer, eligible - (excludedFor.has(prayer) ? excluded : 0));
  return { eligible, excluded, perPrayer };
}

export function estimate(draft: QadaDraft): EstimateResult {
  const issues: EstimateIssue[] = [];
  const sums = new Map<PrayerType, { value: number; fromPeriod: boolean; fromCount: boolean }>();
  const add = (prayer: PrayerType, value: number, fromPeriod: boolean) => {
    const s = sums.get(prayer) ?? { value: 0, fromPeriod: false, fromCount: false };
    s.value += value;
    if (fromPeriod) s.fromPeriod = true; else s.fromCount = true;
    sums.set(prayer, s);
  };
  let eligibleDays = 0, exclusions = 0;
  const datedByPrayer = new Map<PrayerType, { from: number; to: number; i: number }[]>();
  const approxPrayers = new Set<PrayerType>();

  draft.entries.forEach((e, i) => {
    if (e.kind === 'count') {
      if (e.value === null) return; // "I'm not sure": stays unknown, never 0
      if (!isCount(e.value)) { issues.push({ code: 'invalid_count', entryIndex: i, prayer: e.prayer, blocking: true }); return; }
      add(e.prayer, e.value, false);
      return;
    }
    const r = periodDays(e, i, issues);
    if (!r) return;
    eligibleDays += r.eligible;
    exclusions += r.excluded;
    for (const [prayer, n] of r.perPrayer) add(prayer, n, true);
    for (const prayer of e.prayers) {
      if (e.mode === 'approx') approxPrayers.add(prayer);
      else datedByPrayer.set(prayer, [...(datedByPrayer.get(prayer) ?? []), { from: dayNumber(e.from!), to: dayNumber(e.to!), i }]);
    }
  });

  for (const [prayer, ranges] of datedByPrayer) {
    ranges.sort((a, b) => a.from - b.from);
    let maxTo = -Infinity;
    for (const r of ranges) {
      if (r.from <= maxTo) { issues.push({ code: 'overlap_same_type', entryIndex: r.i, prayer, blocking: true }); break; }
      maxTo = Math.max(maxTo, r.to);
    }
  }
  for (const [prayer, s] of sums) {
    // Counts beside periods, or approx beside dated, cannot be checked by date: ask, do not block (QAD-04).
    if ((s.fromCount && s.fromPeriod) || (approxPrayers.has(prayer) && datedByPrayer.has(prayer))) {
      issues.push({ code: 'possible_duplicate_count_and_period', prayer, blocking: false });
    }
  }

  const perPrayer = {} as Record<PrayerType, PrayerTarget>;
  let total = 0;
  for (const prayer of PRAYERS) {
    const s = sums.get(prayer);
    perPrayer[prayer] = s
      ? { status: 'confirmed', value: s.value, basis: s.fromPeriod ? 'estimate' : 'count_entered' }
      : { status: 'unknown', value: null, basis: 'unknown' };
    total += s?.value ?? 0;
  }
  const scope = PRAYERS.every((p) => perPrayer[p].status === 'confirmed') ? 'all' : 'confirmedPortion';
  return { perPrayer, eligibleDays, exclusions, total, scope, issues };
}
