// SUN-01–SUN-03 pure rules. No IndexedDB, no clock reads: callers pass `now` and the day record.
// Sunnah code never reads or writes qada stores (S-14).
import { localDate as toLocalDate } from '@/lib/clock';
import type { SunnahCard, SunnahDayView, SunnahFilters } from '@/lib/contracts/sunnah';
import type { SunnahDayRecord } from '@/lib/db/schema';
import { addDays, localToUtc } from '@/lib/schedule';

export const DEFAULT_FILTERS: SunnahFilters = { interests: [], maxMinutes: null, freeOnly: false };
/** Proposed: a deck that cannot reach the 5 milestone is "short"; `Let's do these` still works from one selection. */
export const SHORT_DECK_BELOW = 5;

/** A rule violation (wrong card, remove a done item…). The adapter maps it to `validation_failed`. */
export class SunnahRuleError extends Error {}

/** 3, 5, 10, 15, 20, … (SUN-02). */
export const isMilestone = (n: number): boolean => n === 3 || (n >= 5 && n % 5 === 0);

export function filtersKey(f: SunnahFilters): string {
  return JSON.stringify([[...f.interests].sort(), f.maxMinutes, f.freeOnly]);
}

// FNV-1a 32-bit: deterministic and synchronous; not a security hash (the salt only varies order per install).
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** ADR-11: seed = hash(localDate, filtersKey, installSalt), as 8 hex chars. */
export function deckSeed(localDate: string, filters: SunnahFilters, installSalt: string): string {
  return fnv1a(`${localDate}|${filtersKey(filters)}|${installSalt}`).toString(16).padStart(8, '0');
}

/** Fisher–Yates with mulberry32 seeded from the hex seed. Same seed → same order. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  let a = parseInt(seed, 16) >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** SUN-01 eligibility. `variable`-minute cards are excluded when a time limit is set (Proposed). */
export function eligibleCards(cards: readonly SunnahCard[], f: SunnahFilters): SunnahCard[] {
  return cards.filter((c) =>
    (f.interests.length === 0 || c.interests.some((i) => f.interests.includes(i)))
    && (f.maxMinutes === null || (c.minutes !== 'variable' && c.minutes <= f.maxMinutes))
    && (!f.freeOnly || c.cost === 'free'));
}

function shuffledIds(cards: readonly SunnahCard[], localDate: string, filters: SunnahFilters, salt: string, exclude: ReadonlySet<string>) {
  const seed = deckSeed(localDate, filters, salt);
  const ids = eligibleCards(cards, filters).map((c) => c.cardId).filter((id) => !exclude.has(id)).sort();
  return { deckSeed: seed, ids: seededShuffle(ids, seed) };
}

/** A fresh active day. Filters carry over from the previous day (Proposed). */
export function newDay(localDate: string, filters: SunnahFilters, cards: readonly SunnahCard[], installSalt: string): SunnahDayRecord {
  const { deckSeed: seed, ids } = shuffledIds(cards, localDate, filters, installSalt, new Set());
  return {
    localDate, filters, deckSeed: seed, deckOrder: ids, cursor: 0, selected: [], seenMilestones: [],
    items: {}, checklistStartedAt: null, status: 'active',
  };
}

/**
 * New filters: the cards already seen (before the cursor) stay in place, and the unseen part is rebuilt for the
 * new filter set, so the cursor stays valid and selected cards stay selected (SUN-01, ADR-11).
 */
export function applyFilters(rec: SunnahDayRecord, filters: SunnahFilters, cards: readonly SunnahCard[], installSalt: string): SunnahDayRecord {
  const seen = rec.deckOrder.slice(0, rec.cursor);
  const { deckSeed: seed, ids } = shuffledIds(cards, rec.localDate, filters, installSalt, new Set(seen));
  return { ...rec, filters, deckSeed: seed, deckOrder: [...seen, ...ids] };
}

export type DeckAction = { kind: 'select' | 'skip'; cardId: string; prevCursor: number };

function assertCurrent(rec: SunnahDayRecord, cardId: string) {
  if (rec.status !== 'active') throw new SunnahRuleError('day archived');
  if (rec.deckOrder[rec.cursor] !== cardId) throw new SunnahRuleError('not the current card');
}

/** `Add`: returns the milestone to show now (once per day: it is recorded as seen immediately). */
export function select(rec: SunnahDayRecord, cardId: string, now: Date): { rec: SunnahDayRecord; milestone: number | null; action: DeckAction } {
  assertCurrent(rec, cardId);
  const selected = rec.selected.includes(cardId) ? rec.selected : [...rec.selected, cardId];
  const n = selected.length;
  const milestone = isMilestone(n) && !rec.seenMilestones.includes(n) ? n : null;
  // After the checklist has started, new selections join it (SUN-03 `Add more`).
  const items = rec.checklistStartedAt && !rec.items[cardId]
    ? { ...rec.items, [cardId]: { addedAt: now.toISOString(), doneAt: null } } : rec.items;
  return {
    rec: { ...rec, selected, items, cursor: rec.cursor + 1, seenMilestones: milestone ? [...rec.seenMilestones, milestone] : rec.seenMilestones },
    milestone,
    action: { kind: 'select', cardId, prevCursor: rec.cursor },
  };
}

export function skip(rec: SunnahDayRecord, cardId: string): { rec: SunnahDayRecord; action: DeckAction } {
  assertCurrent(rec, cardId);
  return { rec: { ...rec, cursor: rec.cursor + 1 }, action: { kind: 'skip', cardId, prevCursor: rec.cursor } };
}

/** Reverts one add or skip. `seenMilestones` is kept, so undo then re-add never re-shows a milestone. */
export function undo(rec: SunnahDayRecord, action: DeckAction): SunnahDayRecord {
  if (rec.status !== 'active') throw new SunnahRuleError('day archived');
  if (action.kind === 'skip') return { ...rec, cursor: action.prevCursor };
  if (rec.items[action.cardId]?.doneAt) throw new SunnahRuleError('item already done');
  const items = { ...rec.items };
  delete items[action.cardId];
  return { ...rec, cursor: action.prevCursor, selected: rec.selected.filter((id) => id !== action.cardId), items };
}

export function dismissMilestone(rec: SunnahDayRecord, n: number): SunnahDayRecord {
  return rec.seenMilestones.includes(n) ? rec : { ...rec, seenMilestones: [...rec.seenMilestones, n] };
}

export function startChecklist(rec: SunnahDayRecord, now: Date): SunnahDayRecord {
  if (rec.status !== 'active') throw new SunnahRuleError('day archived');
  if (rec.selected.length === 0) throw new SunnahRuleError('nothing selected');
  const items = { ...rec.items };
  for (const id of rec.selected) items[id] ??= { addedAt: now.toISOString(), doneAt: null };
  return { ...rec, items, checklistStartedAt: rec.checklistStartedAt ?? now.toISOString() };
}

function withItem(rec: SunnahDayRecord, cardId: string, doneAt: string | null): SunnahDayRecord {
  const item = rec.items[cardId];
  if (rec.status !== 'active' || !item) throw new SunnahRuleError('no such item today');
  return { ...rec, items: { ...rec.items, [cardId]: { ...item, doneAt } } };
}

export const markDone = (rec: SunnahDayRecord, cardId: string, now: Date) =>
  withItem(rec, cardId, rec.items[cardId]?.doneAt ?? now.toISOString());
export const undoDone = (rec: SunnahDayRecord, cardId: string) => withItem(rec, cardId, null);

/** Remove only unfinished items (SUN-03). The card also leaves `selected` so counts match. */
export function removeItem(rec: SunnahDayRecord, cardId: string): SunnahDayRecord {
  const item = rec.items[cardId];
  if (rec.status !== 'active' || !item) throw new SunnahRuleError('no such item today');
  if (item.doneAt) throw new SunnahRuleError('item already done');
  const items = { ...rec.items };
  delete items[cardId];
  return { ...rec, items, selected: rec.selected.filter((id) => id !== cardId) };
}

/** Σ minutes of selected cards, plus how many are "you choose the amount". */
export function effort(selected: readonly SunnahCard[]): SunnahDayView['effort'] {
  let knownMinutes = 0;
  let variableCount = 0;
  for (const c of selected) {
    if (c.minutes === 'variable') variableCount++;
    else knownMinutes += c.minutes;
  }
  return { knownMinutes, variableCount };
}

/**
 * SUN-03 rollover decision. A later date always wins: if a stored day is later than `today` (device clock moved
 * back), it stays current and nothing is un-archived. Every active day before the current one is archived.
 */
export function planRollover(today: string, days: readonly Pick<SunnahDayRecord, 'localDate' | 'status'>[]): { current: string; archive: string[] } {
  const current = days.reduce((max, d) => (d.localDate > max ? d.localDate : max), today);
  return { current, archive: days.filter((d) => d.status === 'active' && d.localDate < current).map((d) => d.localDate) };
}

/** Milliseconds until the next 00:00 in Asia/Kuala_Lumpur, for the rollover timer. */
export function msUntilNextLocalMidnight(now: Date): number {
  return Date.parse(localToUtc(addDays(toLocalDate(now), 1), '00:00')) - now.getTime();
}

/** Record → view. Cards removed from the catalog mid-day are skipped (06 §8 / SUN-01 failure table). */
export function toDayView(rec: SunnahDayRecord, cards: readonly SunnahCard[], milestone: number | null): SunnahDayView {
  const byId = new Map(cards.map((c) => [c.cardId, c]));
  const deck = rec.deckOrder.flatMap((id) => byId.get(id) ?? []);
  const cursor = rec.deckOrder.slice(0, rec.cursor).filter((id) => byId.has(id)).length;
  const eligible = eligibleCards(cards, rec.filters).length;
  return {
    localDate: rec.localDate, deck, cursor, selected: rec.selected, milestone,
    effort: effort(rec.selected.flatMap((id) => byId.get(id) ?? [])),
    items: rec.items,
    checklistStarted: rec.checklistStartedAt !== null,
    shortDeck: eligible > 0 && eligible < SHORT_DECK_BELOW,
  };
}
