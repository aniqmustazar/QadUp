// Guide §6.2 / design 03 §3.1, 04 §3 and §5.
import { z } from 'zod';
import type { NextReminder } from './schedule';

export const PrayerTypeSchema = z.enum(['subuh', 'zohor', 'asar', 'maghrib', 'isyak']);
export type PrayerType = z.infer<typeof PrayerTypeSchema>;
export const PRAYERS: readonly PrayerType[] = PrayerTypeSchema.options; // daily order Subuh→Isyak

export type PrayerTarget =
  | { status: 'confirmed'; value: number; basis: 'count_entered' | 'estimate' }   // 0 allowed
  | { status: 'unknown'; value: null; basis: 'unknown' };                          // never coerce to 0

// 03 §3.1 exclusions: dates must lie inside the period; no reason field (QAD-04).
export interface Exclusions { dates: string[]; excludedDayCount: number; prayers: PrayerType[] }

// 03 §3.1 entries[]: quick count or period.
export type EstimateEntry =
  | { kind: 'count'; prayer: PrayerType; value: number | null }
  | {
      kind: 'period'; mode: 'dates' | 'approx';
      from: string | null; to: string | null;              // inclusive civil dates (mode 'dates')
      years: number | null; extraDays: number | null; daysPerYear: number; // mode 'approx', daysPerYear default 365
      prayers: PrayerType[]; pattern: 'all' | 'weekdays' | 'custom'; weekdays: number[]; // ISO 1–7
      exclusions: Exclusions;
    };

export interface QadaDraft { draftId: string; baseRevision: number | null; entries: EstimateEntry[] }

export type EstimateIssueCode = 'reversed_dates' | 'invalid_count' | 'exclusion_out_of_range'
  | 'overlap_same_type' | 'possible_duplicate_count_and_period';
export interface EstimateIssue { code: EstimateIssueCode; entryIndex?: number; prayer?: PrayerType; blocking: boolean }

export interface EstimateResult {                // `estimate(draft)` output, 04 §3
  perPrayer: Record<PrayerType, PrayerTarget>; eligibleDays: number; exclusions: number;
  total: number; scope: 'all' | 'confirmedPortion'; issues: EstimateIssue[];
}

// POST /api/qada/parse (04 §5). Never saved automatically.
export const QadaParseRequestSchema = z.strictObject({
  text: z.string().min(1).max(1000),
});
export type QadaParseRequest = z.infer<typeof QadaParseRequestSchema>;

export const ParseProposalSchema = z.object({
  periods: z.array(z.unknown()),
  quickCounts: z.partialRecord(PrayerTypeSchema, z.number().int().nonnegative()),
  ambiguities: z.array(z.object({ field: z.string(), phrase: z.string(), question: z.string() })),
});
export interface ParseProposal {
  periods: unknown[]; quickCounts: Partial<Record<PrayerType, number>>;
  ambiguities: { field: string; phrase: string; question: string }[];
}

export type Forecast =
  | { kind: 'date'; finishDate: string; scope: 'all' | 'confirmedPortion' }
  | { kind: 'pace'; scheduledDays: number; scope: 'all' | 'confirmedPortion' }
  | { kind: 'none' };                            // wholly unknown: no %, no date

export type NextPrayer = { prayer: PrayerType } | { chooseRequired: true };

export interface QadaPlanSummary {
  planId: string; revision: number; targets: Record<PrayerType, PrayerTarget>;
  activeCount: Record<PrayerType, number>; remaining: Record<PrayerType, number | null>;
  forecast: Forecast; partial: boolean;
}

// count: prayers in one entry (batch), 1..remaining. Entries saved before batches have no count and mean 1.
export interface LogCompletionInput { completionId: string; prayer: PrayerType; source: 'guide' | 'logPrayer' | 'reminder' | 'makeOneUpNow'; count?: number }
export interface QadaLogEntry extends LogCompletionInput { localDate: string; recordedAt: string; state: 'active' | 'undone' }
export const entryCount = (e: Pick<QadaLogEntry, 'count'>) => e.count ?? 1;

/** Prayers that can be logged now: a confirmed target above 0 with some left (the db layer enforces the same rule). */
export const loggablePrayers = (remaining: Record<PrayerType, number | null>) => PRAYERS.filter((p) => (remaining[p] ?? 0) > 0);

export type TodayState = (
  | { kind: 'setup' }
  | { kind: 'active'; next: NextPrayer; reminder: NextReminder | null; plan: QadaPlanSummary }
  | { kind: 'targetReached'; plan: QadaPlanSummary; unknownPrayers: PrayerType[] }
) & { currentPrayer?: PrayerType };   // time-of-day prayer for the guide link; set by loadToday
