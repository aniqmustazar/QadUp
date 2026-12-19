// SUN-01–SUN-03 live SunnahPort. Writes only `sunnahDays` (and the install salt); never `qadaLog` (S-14).
import { localDate, systemClock } from '@/lib/clock';
import type { AppError, Result } from '@/lib/contracts/common';
import type { SunnahCard, SunnahDayView } from '@/lib/contracts/sunnah';
import { getInstallSalt, rollover, updateDay } from '@/lib/db/sunnahRepo';
import type { SunnahDayRecord } from '@/lib/db/schema';
import type { SunnahPort } from '@/lib/ports';
import * as sunnah from '@/lib/sunnah';
import catalog from '@/content/catalog/v1/sunnah-cards.json';

type CatalogCard = SunnahCard & { status: 'verified' | 'pending' | 'withdrawn'; verifiedAt?: string | null; verifiedBy?: string | null };

/** Decision (Aniq, 2026-12-19): pending cards are shown with a "pending review" label; only withdrawn ones are hidden. */
export function catalogCards(raw: readonly CatalogCard[]): SunnahCard[] {
  return raw.filter((c) => c.status !== 'withdrawn')
    .map(({ status, verifiedAt: _a, verifiedBy: _b, ...card }) => ({ ...card, pendingReview: status !== 'verified' }));
}

const cards = catalogCards(catalog as CatalogCard[]);

const UNDO_DEPTH = 10; // Proposed (SUN-02)
let undoStack: { localDate: string; actions: sunnah.DeckAction[] } = { localDate: '', actions: [] };

function toError(e: unknown): AppError {
  if (e instanceof sunnah.SunnahRuleError) return { category: 'validation_failed', retryable: false, messageKey: 'error.validationFailed' };
  const quota = (e as DOMException | undefined)?.name === 'QuotaExceededError';
  return quota
    ? { category: 'local_quota_exceeded', retryable: false, messageKey: 'error.localQuotaExceeded' }
    : { category: 'local_write_failed', retryable: true, messageKey: 'error.localWriteFailed' };
}

async function run(fn: () => Promise<SunnahDayView>): Promise<Result<SunnahDayView>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: toError(e) };
  }
}

/** rolloverIfNeeded: archive past days and return today's record (SUN-03). */
async function today(): Promise<{ rec: SunnahDayRecord; salt: string }> {
  const salt = await getInstallSalt();
  const rec = await rollover(localDate(systemClock.now()), (d, f) => sunnah.newDay(d, f ?? sunnah.DEFAULT_FILTERS, cards, salt));
  if (undoStack.localDate !== rec.localDate) undoStack = { localDate: rec.localDate, actions: [] };
  return { rec, salt };
}

async function mutate(fn: (rec: SunnahDayRecord, salt: string) => SunnahDayRecord, milestone: () => number | null = () => null) {
  const { rec, salt } = await today();
  const next = await updateDay(rec.localDate, (r) => fn(r, salt));
  return sunnah.toDayView(next, cards, milestone());
}

function pushUndo(action: sunnah.DeckAction) {
  undoStack.actions = [...undoStack.actions, action].slice(-UNDO_DEPTH);
}

export const sunnahPort: SunnahPort = {
  loadDay: () => run(async () => sunnah.toDayView((await today()).rec, cards, null)),

  setFilters: (f) => run(() => mutate((r, salt) => sunnah.applyFilters(r, f, cards, salt))),

  selectCard: (id) => run(async () => {
    const out: { milestone: number | null; action?: sunnah.DeckAction } = { milestone: null };
    const view = await mutate((r) => {
      const res = sunnah.select(r, id, systemClock.now());
      out.milestone = res.milestone;
      out.action = res.action;
      return res.rec;
    }, () => out.milestone);
    if (out.action) pushUndo(out.action);
    return view;
  }),

  skipCard: (id) => run(async () => {
    const out: { action?: sunnah.DeckAction } = {};
    const view = await mutate((r) => {
      const res = sunnah.skip(r, id);
      out.action = res.action;
      return res.rec;
    });
    if (out.action) pushUndo(out.action);
    return view;
  }),

  undoSelection: () => run(async () => {
    const { rec } = await today();
    const action = undoStack.actions.at(-1);
    if (!action) return sunnah.toDayView(rec, cards, null);
    const view = await mutate((r) => sunnah.undo(r, action));
    undoStack.actions = undoStack.actions.slice(0, -1); // popped only after the write commits
    return view;
  }),

  dismissMilestone: (n) => run(() => mutate((r) => sunnah.dismissMilestone(r, n))),
  startChecklist: () => run(() => mutate((r) => sunnah.startChecklist(r, systemClock.now()))),
  markSunnahDone: (id) => run(() => mutate((r) => sunnah.markDone(r, id, systemClock.now()))),
  undoSunnahDone: (id) => run(() => mutate((r) => sunnah.undoDone(r, id))),
  removeChecklistItem: (id) => run(() => mutate((r) => sunnah.removeItem(r, id))),
};
