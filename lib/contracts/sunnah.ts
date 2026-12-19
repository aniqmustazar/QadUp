// Guide §6.5 / design 03 §3.4–§3.5.
import type { Lang } from './common';

export interface SunnahCard { cardId: string; action: Record<Lang, string>; minutes: number | 'variable'; cost: 'free' | 'variable'; interests: string[]; timing?: string; prerequisites?: string; sourceIds: string[];
  pendingReview?: boolean }      // not yet verified: the UI shows the `sunnah.pendingReview` label
export interface SunnahFilters { interests: string[]; maxMinutes: number | null; freeOnly: boolean }

export interface SunnahDayView {
  localDate: string; deck: SunnahCard[]; cursor: number; selected: string[];
  milestone: number | null;                      // 3, 5, 10, 15, 20… to show now, once per day
  effort: { knownMinutes: number; variableCount: number };
  items: Record<string, { addedAt: string; doneAt: string | null }>;
  checklistStarted: boolean; shortDeck: boolean;
}
