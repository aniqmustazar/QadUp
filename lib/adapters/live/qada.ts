// Live QadaPort (T1): repositories + pure rules. Real failures return real ErrorCategory results, never fixtures.
import type { AppError, Result } from '@/lib/contracts/common';
import { LocalTimeSchema } from '@/lib/contracts/common';
import { PrayerTypeSchema } from '@/lib/contracts/qada';
import type { ScheduleSlot, TimetableSnapshot } from '@/lib/contracts/schedule';
import type { QadaPort } from '@/lib/ports';
import { systemClock } from '@/lib/clock';
import { openQadUpDb } from '@/lib/db/open';
import type { QadaPlanRecord } from '@/lib/db/schema';
import * as planRepo from '@/lib/db/planRepo';
import * as logRepo from '@/lib/db/logRepo';
import { estimate } from '@/lib/qada/estimate';
import { nextPrayer, planSummary, todayState } from '@/lib/qada/progress';
import { parseDescription } from '@/lib/tanya/api';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (category: AppError['category'], messageKey: string, retryable = false): Result<never> =>
  ({ ok: false, error: { category, retryable, messageKey } });

function localError(e: unknown): Result<never> {
  if (e instanceof planRepo.StaleRevisionError) return fail('stale_revision', 'error.staleRevision', true);
  if (e instanceof logRepo.LogNotFoundError) return fail('not_found', 'error.notFound');
  if ((e as DOMException)?.name === 'QuotaExceededError') return fail('local_quota_exceeded', 'error.localQuotaExceeded');
  return fail('local_write_failed', 'error.localWriteFailed', true);
}

// TODO(T2): read through T2's lib/db/timetableRepo once merged; this direct read only picks the newest WLY01 copy.
async function readTimetable(plan: QadaPlanRecord | undefined): Promise<TimetableSnapshot | null> {
  if (!plan?.coverageConfirmedAt) return null; // anchored slots stay suspended until the user confirms WLY01 (REM-01)
  const all = await (await openQadUpDb()).getAll('timetables');
  return all.filter((t) => t.zone === 'WLY01').sort((a, b) => b.coveredTo.localeCompare(a.coveredTo))[0] ?? null;
}

async function summaryOf(plan: QadaPlanRecord) {
  const now = systemClock.now();
  return planSummary(plan, await logRepo.activeCounts(), await readTimetable(plan), now);
}

const validSlot = (s: ScheduleSlot) =>
  s.weekdays.length > 0 && s.weekdays.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)
  && Number.isInteger(s.prayersPerSlot) && s.prayersPerSlot >= 0 && s.prayersPerSlot <= 10
  && (s.kind === 'fixed'
    ? LocalTimeSchema.safeParse(s.fixedTime).success
    : PrayerTypeSchema.safeParse(s.anchor).success && Number.isInteger(s.offsetMinutes)
      && s.offsetMinutes! >= -120 && s.offsetMinutes! <= 240); // QAD-05 offset range (Proposed)

export const qadaPort: QadaPort = {
  async loadToday() {
    try {
      const now = systemClock.now();
      const [plan, counts, last] = await Promise.all([planRepo.get(), logRepo.activeCounts(), logRepo.lastActivePrayer()]);
      return ok(todayState(plan, counts, last, await readTimetable(plan), now));
    } catch (e) {
      return localError(e);
    }
  },

  estimate,

  parseDescription, // T5's client helper: POST /api/qada/parse

  async confirmQadaPlan(draft) {
    const result = estimate(draft);
    const blocking = result.issues.filter((i) => i.blocking);
    if (blocking.some((i) => i.code === 'overlap_same_type')) return fail('overlap_unresolved', 'error.overlapUnresolved');
    if (blocking.length) return fail('validation_failed', 'error.validationFailed');
    try {
      const plan = await planRepo.confirm(draft, result.perPrayer, systemClock.now());
      return ok(await summaryOf(plan));
    } catch (e) {
      return localError(e); // the caller keeps its draft in memory and offers Retry
    }
  },

  async logCompletion(input) {
    try {
      return ok({ status: await logRepo.add(input, systemClock.now()) });
    } catch (e) {
      return localError(e);
    }
  },

  async undoCompletion(completionId) {
    try {
      return ok({ status: await logRepo.undo(completionId, systemClock.now()) });
    } catch (e) {
      return localError(e);
    }
  },

  async listHistory() {
    try {
      return ok(await logRepo.list());
    } catch (e) {
      return localError(e);
    }
  },

  async updateSchedule(slots, baseRevision) {
    if (!slots.every(validSlot)) return fail('validation_failed', 'error.validationFailed');
    try {
      return ok(await summaryOf(await planRepo.updateSchedule(slots, baseRevision, systemClock.now())));
    } catch (e) {
      return localError(e);
    }
  },

  async chooseNext(prayer) {
    try {
      const plan = await planRepo.setNextOverride(prayer);
      if (!plan) return ok(prayer ? { prayer } : { chooseRequired: true }); // no plan: nothing to store
      const [counts, last] = await Promise.all([logRepo.activeCounts(), logRepo.lastActivePrayer()]);
      return ok(nextPrayer(plan.targets, counts, last, plan.schedule.nextOverride));
    } catch (e) {
      return localError(e);
    }
  },
};
