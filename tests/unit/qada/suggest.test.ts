import { describe, expect, it } from 'vitest';
import type { PrayerType, QadaLogEntry, QadaPlanSummary } from '@/lib/contracts/qada';
import { suggest } from '@/lib/qada/suggest';

const remaining = (r: Partial<Record<PrayerType, number | null>>) =>
  ({ remaining: { subuh: null, zohor: null, asar: null, maghrib: null, isyak: null, ...r } }) as QadaPlanSummary;
const log = (localDate: string, state: 'active' | 'undone' = 'active') =>
  ({ completionId: localDate + Math.random(), prayer: 'subuh', source: 'logPrayer', localDate, recordedAt: '', state }) as QadaLogEntry;

describe('suggest', () => {
  it('next = most remaining; streak counts back from today; pace from the last 14 days', () => {
    const logs = ['2027-03-02', '2027-03-01', '2027-02-28'].map((d) => log(d));
    expect(suggest(remaining({ subuh: 10, isyak: 90 }), logs, 'zohor', '2027-03-02')).toEqual([
      { key: 'sugNext', prayer: 'isyak', after: 'zohor' },
      { key: 'sugStreak', n: 3 },
      { key: 'sugPace', months: 16 },   // 100 left at 3/14 a day ≈ 467 days
    ]);
  });
  it('a gap of more than a day asks to restart; undone logs do not count', () => {
    expect(suggest(remaining({ subuh: 5 }), [log('2027-02-01'), log('2027-03-02', 'undone')], 'asar', '2027-03-02'))
      .toEqual([{ key: 'sugNext', prayer: 'subuh', after: 'asar' }, { key: 'sugRestart' }]);
  });
  it('all unknown asks for counts', () => {
    expect(suggest(remaining({}), [], 'asar', '2027-03-02')).toEqual([{ key: 'sugSetCounts' }]);
  });
});
