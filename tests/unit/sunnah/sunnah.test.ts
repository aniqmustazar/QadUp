// SUN-01–SUN-03 (AT-13, AT-14 unit layer). Pure rules with a controlled clock; no IndexedDB.
// Cards are FICTIONAL fixtures, not catalog content.
import { describe, expect, it } from 'vitest';
import type { SunnahCard } from '@/lib/contracts/sunnah';
import {
  DEFAULT_FILTERS, SunnahRuleError, applyFilters, eligibleCards, isMilestone, markDone, msUntilNextLocalMidnight,
  newDay, planRollover, removeItem, select, skip, startChecklist, toDayView, undo,
} from '@/lib/sunnah';

const card = (cardId: string, minutes: number | 'variable', cost: 'free' | 'variable' = 'free', interests = ['kindness']): SunnahCard =>
  ({ cardId, action: { ms: cardId, en: cardId }, minutes, cost, interests, sourceIds: ['src-test'] });
const cards: SunnahCard[] = [
  ...Array.from({ length: 20 }, (_, i) => card(`c${i}`, (i % 3) + 1)),
  card('charity', 'variable', 'variable', ['charity']),
];
const salt = 'test-salt';
const now = new Date('2027-03-02T02:00:00Z');

/** Select the current card `n` times. */
function selectN(rec: ReturnType<typeof newDay>, n: number) {
  const shown: number[] = [];
  for (let i = 0; i < n; i++) {
    const out = select(rec, rec.deckOrder[rec.cursor], now);
    rec = out.rec;
    if (out.milestone) shown.push(out.milestone);
  }
  return { rec, shown };
}

describe('deck order (SUN-01)', () => {
  it('same date, filters and salt give the same order on refresh', () => {
    expect(newDay('2027-03-02', DEFAULT_FILTERS, cards, salt).deckOrder)
      .toEqual(newDay('2027-03-02', DEFAULT_FILTERS, [...cards].reverse(), salt).deckOrder);
  });

  it('the next local date gives a different order', () => {
    expect(newDay('2027-03-03', DEFAULT_FILTERS, cards, salt).deckOrder)
      .not.toEqual(newDay('2027-03-02', DEFAULT_FILTERS, cards, salt).deckOrder);
  });

  it('free-only omits the charity card; a time limit omits variable cards', () => {
    expect(eligibleCards(cards, { ...DEFAULT_FILTERS, freeOnly: true }).map((c) => c.cardId)).not.toContain('charity');
    expect(eligibleCards(cards, { ...DEFAULT_FILTERS, maxMinutes: 10 }).map((c) => c.cardId)).not.toContain('charity');
  });

  it('a short deck is flagged and still allows starting with one card', () => {
    const f = { interests: [], maxMinutes: 1, freeOnly: true };
    const few = cards.slice(0, 7); // c0, c3, c6 have 1 minute
    let rec = newDay('2027-03-02', f, few, salt);
    const view = toDayView(rec, few, null);
    expect(view.deck).toHaveLength(3);
    expect(view.shortDeck).toBe(true);
    rec = select(rec, rec.deckOrder[0], now).rec;
    expect(startChecklist(rec, now).checklistStartedAt).not.toBeNull();
  });

  it('changing filters keeps seen cards and selections, rebuilds only the unseen part', () => {
    let rec = newDay('2027-03-02', DEFAULT_FILTERS, cards, salt);
    rec = select(rec, rec.deckOrder[0], now).rec;
    rec = skip(rec, rec.deckOrder[1]).rec;
    const seen = rec.deckOrder.slice(0, 2);
    const next = applyFilters(rec, { ...DEFAULT_FILTERS, freeOnly: true }, cards, salt);
    expect(next.deckOrder.slice(0, 2)).toEqual(seen);
    expect(next.cursor).toBe(2);
    expect(next.selected).toEqual(rec.selected);
    expect(next.deckOrder.slice(2)).not.toContain('charity');
    expect(new Set(next.deckOrder).size).toBe(next.deckOrder.length);
  });

  it('selecting a card that is not the current one is rejected', () => {
    const rec = newDay('2027-03-02', DEFAULT_FILTERS, cards, salt);
    expect(() => select(rec, rec.deckOrder[5], now)).toThrow(SunnahRuleError);
  });
});

describe('milestones (SUN-02)', () => {
  it('isMilestone is true for 3, 5, 10, 15, 20, 25, 30 only (1–30)', () => {
    const hits = Array.from({ length: 30 }, (_, i) => i + 1).filter(isMilestone);
    expect(hits).toEqual([3, 5, 10, 15, 20, 25, 30]);
  });

  it('each milestone is shown once as the count reaches it', () => {
    const { shown } = selectN(newDay('2027-03-02', DEFAULT_FILTERS, cards, salt), 20);
    expect(shown).toEqual([3, 5, 10, 15, 20]);
  });

  it('undo across a milestone then re-add does not re-show it', () => {
    let rec = newDay('2027-03-02', DEFAULT_FILTERS, cards, salt);
    ({ rec } = selectN(rec, 2));
    const third = select(rec, rec.deckOrder[rec.cursor], now);
    expect(third.milestone).toBe(3);
    rec = undo(third.rec, third.action);
    expect(rec.selected).toHaveLength(2);
    expect(rec.seenMilestones).toEqual([3]);
    expect(select(rec, rec.deckOrder[rec.cursor], now).milestone).toBeNull();
  });

  it('effort sums known minutes and counts variable cards', () => {
    const rec = { ...newDay('2027-03-02', DEFAULT_FILTERS, cards, salt), selected: ['c0', 'c1', 'charity'] };
    expect(toDayView(rec, cards, null).effort).toEqual({ knownMinutes: 3, variableCount: 1 });
  });
});

describe('checklist (SUN-03)', () => {
  it('one item per card, mark done, and removing a done item is rejected', () => {
    let rec = selectN(newDay('2027-03-02', DEFAULT_FILTERS, cards, salt), 2).rec;
    rec = startChecklist(rec, now);
    rec = startChecklist(rec, now);
    expect(Object.keys(rec.items)).toHaveLength(2);
    const [a, b] = rec.selected;
    rec = markDone(rec, a, now);
    expect(rec.items[a].doneAt).toBe(now.toISOString());
    expect(() => removeItem(rec, a)).toThrow(SunnahRuleError);
    rec = removeItem(rec, b);
    expect(rec.items[b]).toBeUndefined();
    expect(rec.selected).toEqual([a]);
  });

  it('a selection after the checklist started joins the checklist', () => {
    let rec = startChecklist(selectN(newDay('2027-03-02', DEFAULT_FILTERS, cards, salt), 1).rec, now);
    const id = rec.deckOrder[rec.cursor];
    rec = select(rec, id, now).rec;
    expect(rec.items[id]).toEqual({ addedAt: now.toISOString(), doneAt: null });
  });
});

describe('rollover with a controlled clock (SUN-03)', () => {
  it('crossing Malaysian midnight archives the old day and makes the new day current', () => {
    // 2027-03-02T15:59:59Z = 23:59:59 local; 16:00:00Z = 00:00:00 local on 03-03, whatever the device zone.
    const days = [{ localDate: '2027-03-02', status: 'active' as const }];
    expect(planRollover('2027-03-02', days)).toEqual({ current: '2027-03-02', archive: [] });
    expect(planRollover('2027-03-03', days)).toEqual({ current: '2027-03-03', archive: ['2027-03-02'] });
  });

  it('a clock moving back never un-archives: the later day stays current', () => {
    const days = [{ localDate: '2027-03-02', status: 'archived' as const }, { localDate: '2027-03-03', status: 'active' as const }];
    expect(planRollover('2027-03-02', days)).toEqual({ current: '2027-03-03', archive: [] });
  });

  it('the midnight timer fires at 00:00 Asia/Kuala_Lumpur', () => {
    expect(msUntilNextLocalMidnight(new Date('2027-03-02T15:59:59Z'))).toBe(1000);
    expect(msUntilNextLocalMidnight(new Date('2027-03-02T16:00:00Z'))).toBe(86_400_000);
  });
});

const { catalogCards } = await import('@/lib/adapters/live/sunnah');

describe('catalogCards (Sunnah content decision)', () => {
  const raw = (cardId: string, status: 'verified' | 'pending' | 'withdrawn') =>
    ({ ...card(cardId, 5), status, verifiedAt: null, verifiedBy: null });

  it('hides withdrawn cards, labels pending ones and strips catalog-only fields', () => {
    const out = catalogCards([raw('v', 'verified'), raw('p', 'pending'), raw('w', 'withdrawn')]);
    expect(out.map((c) => [c.cardId, c.pendingReview])).toEqual([['v', false], ['p', true]]);
    expect(Object.keys(out[0])).not.toContain('status');
  });
});
