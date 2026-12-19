import { describe, expect, it } from 'vitest';
import { dayNumber, fromDayNumber, isoWeekday, localDate, localTime } from '@/lib/clock';

describe('clock', () => {
  it('16:30Z on 28 Feb 2024 is 29 Feb 00:30 in Kuala Lumpur', () => {
    const at = new Date('2024-02-28T16:30:00Z');
    expect(localDate(at)).toBe('2024-02-29');
    expect(localTime(at)).toBe('00:30');
  });

  it('day numbers round-trip and reject impossible dates', () => {
    expect(fromDayNumber(dayNumber('2024-02-29'))).toBe('2024-02-29');
    expect(dayNumber('2023-02-29')).toBeNaN();
    expect(dayNumber('2024-1-01')).toBeNaN();
  });

  it('ISO weekday: 1 Jan 2024 is Monday (1), 7 Jan 2024 is Sunday (7)', () => {
    expect(isoWeekday(dayNumber('2024-01-01'))).toBe(1);
    expect(isoWeekday(dayNumber('2024-01-07'))).toBe(7);
  });
});
