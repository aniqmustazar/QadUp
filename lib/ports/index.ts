// Guide §6.6 — command names reuse 04 §3–§4; transport is the adapter's business.
import type { Lang, Result } from '@/lib/contracts/common';
import type {
  EstimateResult, LogCompletionInput, NextPrayer, ParseProposal, PrayerType, QadaDraft,
  QadaLogEntry, QadaPlanSummary, TodayState,
} from '@/lib/contracts/qada';
import type { ReminderState, ScheduleSlot } from '@/lib/contracts/schedule';
import type { TanyaAnswer, TanyaAskInput, TanyaSavePreference, TanyaThreadSummary } from '@/lib/contracts/tanya';
import type { SunnahDayView, SunnahFilters } from '@/lib/contracts/sunnah';
import type { HistoryResult, Routine } from '@/lib/contracts/journey';

export interface QadaPort {
  loadToday(): Promise<Result<TodayState>>;
  estimate(draft: QadaDraft): EstimateResult;                       // pure
  parseDescription(text: string, signal?: AbortSignal): Promise<Result<ParseProposal>>;   // POST /api/qada/parse
  confirmQadaPlan(draft: QadaDraft): Promise<Result<QadaPlanSummary>>;
  logCompletion(input: LogCompletionInput): Promise<Result<{ status: 'saved' | 'alreadySaved' }>>;
  undoCompletion(completionId: string): Promise<Result<{ status: 'undone' | 'alreadyUndone' }>>;
  listHistory(): Promise<Result<QadaLogEntry[]>>;
  updateSchedule(slots: ScheduleSlot[], baseRevision: number): Promise<Result<QadaPlanSummary>>;
  chooseNext(prayer: PrayerType | null): Promise<Result<NextPrayer>>;
  restartPlan(): Promise<Result<void>>;   // progress back to 0, plan and history kept
  deletePlan(): Promise<Result<void>>;    // plan and logs removed, server reminders stopped
}

export interface ReminderPort {
  getReminderState(): Promise<Result<ReminderState>>;
  confirmCoverage(zone: 'WLY01'): Promise<Result<ReminderState>>;
  enablePush(): Promise<Result<ReminderState>>;     // permission request happens inside, on the user's click
  disablePush(): Promise<Result<ReminderState>>;
  snooze(slotId: string, minutes: 10 | 15 | 30): Promise<Result<{ dueAt: string }>>;
  setQuietHours(q: { start: string; end: string } | null): Promise<Result<ReminderState>>;
  pause(until: string | null): Promise<Result<ReminderState>>;
}

export interface TanyaPort {
  getSavePreference(): Promise<TanyaSavePreference>;
  setTanyaSavePreference(p: 'save' | 'noSave'): Promise<Result<void>>;
  speechSupported(): boolean;   // browser speech recognition; false hides the voice button
  listen(lang: Lang, onText: (text: string) => void): Promise<Result<string>>;   // call only after voice consent
  stopListening(): void;
  cancelListening(): void;
  ask(input: TanyaAskInput): Promise<Result<TanyaAnswer>>;
  listThreads(): Promise<Result<TanyaThreadSummary[]>>;
  openThread(threadId: string): Promise<Result<unknown>>;   // messages per 03 §3.3
  deleteThread(threadId: string): Promise<Result<void>>;
  clearTanyaHistory(): Promise<Result<void>>;
  journeyHistory(turns: { role: 'user' | 'assistant'; text: string }[], lang: Lang): Promise<Result<HistoryResult>>;   // My Journey: never saved
  journeyRoutine(input: { image?: string; text?: string }, lang: Lang): Promise<Result<Routine>>;
}

export interface SunnahPort {
  loadDay(): Promise<Result<SunnahDayView>>;              // calls rolloverIfNeeded first
  setFilters(f: SunnahFilters): Promise<Result<SunnahDayView>>;
  selectCard(id: string): Promise<Result<SunnahDayView>>;
  skipCard(id: string): Promise<Result<SunnahDayView>>;
  undoSelection(): Promise<Result<SunnahDayView>>;
  dismissMilestone(n: number): Promise<Result<SunnahDayView>>;
  startChecklist(): Promise<Result<SunnahDayView>>;
  markSunnahDone(id: string): Promise<Result<SunnahDayView>>;
  undoSunnahDone(id: string): Promise<Result<SunnahDayView>>;
  removeChecklistItem(id: string): Promise<Result<SunnahDayView>>;
}

export type ClearLocalDataResult = { local: 'cleared' | 'failed'; push: 'none' | 'cancelled' | 'pending' | 'failed' };

export interface SettingsPort {
  getLanguage(): Promise<Lang>;
  setLanguage(lang: Lang): Promise<Result<void>>;
  clearLocalData(): Promise<ClearLocalDataResult>;
}

export interface QadUpPorts { qada: QadaPort; reminders: ReminderPort; tanya: TanyaPort; sunnah: SunnahPort; settings: SettingsPort }
