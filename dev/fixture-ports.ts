import type { AppError, Lang, Result } from '@/lib/contracts/common';
import { PRAYERS, entryCount, type QadaLogEntry } from '@/lib/contracts/qada';
import type { PushState, ScheduleSlot, TimetableAvailability, TimetableSnapshot } from '@/lib/contracts/schedule';
import type { SunnahCard } from '@/lib/contracts/sunnah';
import type { TanyaAnswer, TanyaSavePreference, TanyaThreadSummary } from '@/lib/contracts/tanya';
import type { QadaPlanRecord } from '@/lib/db/schema';
import type { ClearLocalDataResult, QadUpPorts } from '@/lib/ports';
import { estimate } from '@/lib/qada/estimate';
import { nextPrayer, planSummary, todayState, type Counts } from '@/lib/qada/progress';
import { nextReminder } from '@/lib/schedule';
import * as sunnah from '@/lib/sunnah';

export const sampleDay = '2026-12-19';
const now = new Date('2026-12-19T09:00:00Z');
const recordedAt = now.toISOString();
const weekdays = [1, 2, 3, 4, 5, 6, 7];
const slot: ScheduleSlot = { slotId: 'preview-slot', kind: 'anchored', anchor: 'maghrib', offsetMinutes: 20, weekdays, prayersPerSlot: 1, active: true };
const timetable: TimetableSnapshot = {
  zone: 'WLY01', version: 'fixture', coveredFrom: sampleDay, coveredTo: sampleDay,
  source: { publisher: 'JAKIM e-Solat', url: 'https://example.org', importedAt: recordedAt, verifiedAt: recordedAt, verifiedBy: 'fixture' },
  days: { [sampleDay]: { imsak: '05:48', subuh: '05:58', syuruk: '07:10', zohor: '13:15', asar: '16:38', maghrib: '19:13', isyak: '20:27' } },
};
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const errorKeys = {
  validation_failed: 'validationFailed', consent_required: 'consentRequired', payload_too_large: 'payloadTooLarge',
  unsupported_media: 'unsupportedMedia', rate_limited: 'rateLimited', unauthorized: 'unauthorized', not_found: 'notFound',
  stale_revision: 'staleRevision', coverage_unavailable: 'coverageUnavailable', provider_timeout: 'providerTimeout',
  provider_unavailable: 'providerUnavailable', provider_invalid_output: 'providerInvalidOutput', internal: 'internal',
  local_write_failed: 'localWriteFailed', local_quota_exceeded: 'localQuotaExceeded', overlap_unresolved: 'overlapUnresolved',
  ambiguity_unresolved: 'ambiguityUnresolved', not_in_plan: 'notInPlan', nothing_remaining: 'nothingRemaining',
} satisfies Record<AppError['category'], string>;

const cardLabels = [
  ['Read a short passage', 'Baca petikan ringkas'], ['Greet someone with salam', 'Beri salam kepada seseorang'],
  ['Say something kind', 'Ucapkan sesuatu yang baik'], ['Give within your means', 'Bersedekah mengikut kemampuan'],
  ['Help with a small task', 'Bantu dengan tugas kecil'], ['Make time for reflection', 'Luangkan masa untuk refleksi'],
  ['Check in on a neighbour', 'Tanya khabar jiran'], ['Share a useful reminder', 'Kongsi peringatan yang bermanfaat'],
  ['Offer someone a seat', 'Tawarkan tempat duduk'], ['Thank someone who helped', 'Berterima kasih kepada yang membantu'],
  ['Make space for someone', 'Berikan ruang kepada orang lain'], ['Listen with care', 'Dengar dengan teliti'],
  ['Offer a friend your time', 'Luangkan masa untuk rakan'], ['Share a meal', 'Kongsi makanan'],
  ['Clear a safe walkway', 'Bersihkan laluan yang selamat'], ['Ask how someone is doing', 'Tanya khabar seseorang'],
];
const cards: SunnahCard[] = cardLabels.map(([en, ms], index) => ({
  cardId: `fixture-${index + 1}`, action: { en, ms }, minutes: index % 4 === 3 ? 'variable' : 1 + index % 3,
  cost: index % 4 === 3 ? 'variable' : 'free', interests: [index % 3 === 0 ? 'reflection' : 'kindness'], sourceIds: ['sample-source'],
}));

export function createFixturePorts(scenario: string, preferred: Lang, latency: number, forcedFailure?: string): QadUpPorts & {
  sampleExchange: (language: Lang) => { question: string; answer: TanyaAnswer }[];
} {
  let nextFailure = forcedFailure && Object.hasOwn(errorKeys, forcedFailure) ? forcedFailure as AppError['category'] : undefined;
  const fail = (category: AppError['category'], retryable = true): Result<never> =>
    ({ ok: false, error: { category, retryable, messageKey: `error.${errorKeys[category]}` } });
  async function act<T>(operation: () => Result<T>): Promise<Result<T>> {
    if (latency) await new Promise((resolve) => setTimeout(resolve, latency));
    if (nextFailure) {
      const category = nextFailure;
      nextFailure = undefined;
      return fail(category);
    }
    return operation();
  }

  let lang = preferred;
  let logs: QadaLogEntry[] = [];
  let plan: QadaPlanRecord | undefined;
  const withPlan = ['active', 'active-partial', 'target-reached-with-unknown', 'from-push', 'from-prep', 'unknown-only', 'expired', 'missing', 'zone-mismatch', 'coverage-unconfirmed', 'fixed', 'log-write-fails'].includes(scenario);
  if (withPlan) {
    const entries = PRAYERS.map((prayer, index) => ({
      kind: 'count' as const, prayer,
      value: scenario === 'unknown-only' || (index === 4 && scenario.includes('partial')) || (index === 4 && scenario.includes('unknown')) ?
        null : index === 0 && scenario !== 'target-reached-with-unknown' ? 10 : index === 3 && scenario !== 'target-reached-with-unknown' ? 4 : 0,
    }));
    plan = { planId: 'preview-plan', revision: 1, entries, targets: estimate({ draftId: 'preview-draft', baseRevision: null, entries }).perPrayer,
      schedule: { slots: [{ ...slot, kind: scenario === 'from-prep' ? 'prep' : 'anchored' }], nextOverride: null, paused: false },
      zone: 'WLY01', coverageConfirmedAt: recordedAt, updatedAt: recordedAt };
  }
  if (['active', 'active-partial', 'list', 'undo'].includes(scenario)) {
    logs = Array.from({ length: scenario.startsWith('active') ? 8 : 1 }, (_, index) => ({
      completionId: `example-${index}`, prayer: 'subuh', localDate: sampleDay, recordedAt, state: 'active', source: 'logPrayer',
    }));
  }
  const counts = () => Object.fromEntries(PRAYERS.map((prayer) =>
    [prayer, logs.filter((log) => log.prayer === prayer && log.state === 'active').reduce((n, log) => n + entryCount(log), 0)])) as Counts;
  let slots = scenario === 'fixed' ? [{ ...slot, kind: 'fixed' as const, fixedTime: '20:30' }] : plan?.schedule.slots ?? [slot];
  const coverage = ['expired', 'missing', 'zone-mismatch', 'coverage-unconfirmed'].includes(scenario)
    ? { status: ({ expired: 'expired', missing: 'missing', 'zone-mismatch': 'zoneMismatch', 'coverage-unconfirmed': 'notConfirmed' } as const)[scenario as 'expired' | 'missing' | 'zone-mismatch' | 'coverage-unconfirmed'] }
    : { status: 'covered', zone: timetable.zone, version: timetable.version, coveredTo: timetable.coveredTo } as const;
  let availability: TimetableAvailability = coverage;
  const activeTimetable = () => availability.status === 'covered' ? timetable : null;
  let push: PushState = ({ 'push-active': 'active', 'push-denied': 'denied', 'push-unsupported': 'unsupported',
    'ios-safari-tab': 'unsupported', 'setup-failed': 'setupFailed', 'cancel-pending': 'cancelPending',
    'cancel-failed': 'cancelFailed', paused: 'paused' } as Record<string, PushState>)[scenario] ?? 'none';
  let quietHours = scenario === 'quiet-hours' ? { start: '22:00', end: '07:00' } : null;
  let pausedUntil: string | null = push === 'paused' ? '2026-12-20T00:00:00+08:00' : null;
  const reminder = () => ({ timetable: availability, slots, next: nextReminder(slots, activeTimetable(), now),
    suspendedSlots: availability.status === 'covered' ? [] : slots.filter((item) => item.kind !== 'fixed').map((item) => item.slotId),
    push, quietHours, pausedUntil });

  let save: TanyaSavePreference = ['default', 'choice-unmade'].includes(scenario) ? null : 'save';
  const threads: TanyaThreadSummary[] = [];
  const answers = new Map<string, { question: string; answer: TanyaAnswer }[]>();
  const citation = { marker: 1, sources: [{ sourceId: 'sample-source', title: 'Fictional source card',
    publisher: 'Sample reference library', excerpt: 'Example summary used to demonstrate the source panel.',
    url: 'https://example.org/qadup-sample', language: 'en', withdrawn: scenario === 'withdrawn' }] };
  const answerFor = (messageId: string, answerLang: Lang): TanyaAnswer => {
    if (scenario === 'faq') return { status: 'faq', messageId, reportIssue: true, faq: { faqId: 'sample-faq',
      question: answerLang === 'ms' ? 'Bagaimana panel sumber berfungsi?' : 'How does the source panel work?',
      answer: answerLang === 'ms' ? 'Buka penanda sumber untuk melihat contoh. [1]' : 'Open the marker to inspect a sample reference. [1]', citations: [citation] } };
    if (['limitation-personal', 'invalid-output'].includes(scenario)) return {
      status: 'limitation', messageId, reason: scenario === 'invalid-output' ? 'invalid_output' : 'personal_ruling',
      reportIssue: true, routes: [{ routeId: 'sample-route', name: 'Sample consultation route', url: 'https://example.org/qadup-sample' }],
    };
    return { status: 'answered', messageId, label: 'AI-assisted', reportIssue: true,
      text: answerLang === 'ms' ? 'Ini contoh jawapan. Buka rujukan untuk melihat butirannya. [1]' : 'This is a sample answer. Open the reference to inspect its details. [1]',
      citations: [citation], videos: ['answered-with-clips', 'embed-blocked', 'withdrawn'].includes(scenario)
        ? [1, 2].map((index) => ({ videoId: `sample-clip-${index}`, platform: 'youtube' as const, title: `Sample talk ${index}`,
          speaker: { speakerId: 'speaker-example', name: 'Sample speaker' }, language: 'ms', durationSec: 90, withdrawn: scenario === 'withdrawn' }))
        : [],
    };
  };
  if (scenario === 'history-list') {
    threads.push({ threadId: 'seed-thread', title: 'Sample question', lastActivityAt: recordedAt, saved: true });
    answers.set('seed-thread', [{ question: 'Sample question', answer: answerFor('seed-message', lang) }]);
  }

  const initialFilters = scenario === 'short-free-deck' ? { interests: ['kindness'], maxMinutes: 1, freeOnly: true } : sunnah.DEFAULT_FILTERS;
  let day = sunnah.newDay(sampleDay, initialFilters, cards, 'qadup-fixture');
  let milestone: number | null = null;
  const deckActions: sunnah.DeckAction[] = [];
  if (['checklist-progress', 'sunnah-started', 'milestone-3', 'milestone-15'].includes(scenario)) {
    const count = scenario === 'milestone-15' ? 15 : 3;
    for (let index = 0; index < count; index++) {
      const result = sunnah.select(day, day.deckOrder[day.cursor], now);
      day = result.rec;
      milestone = result.milestone;
    }
    if (scenario === 'checklist-progress' || scenario === 'sunnah-started') {
      day = sunnah.markDone(sunnah.startChecklist(day, now), day.selected[0], now);
      milestone = null;
    }
  }
  const view = () => sunnah.toDayView(day, cards, milestone);
  const editDay = (edit: () => void) => act(() => {
    try { edit(); return ok(view()); }
    catch (error) { if (error instanceof sunnah.SunnahRuleError) return fail('validation_failed', false); throw error; }
  });
  let logFails = scenario === 'log-write-fails';
  let estimateFails = scenario === 'save-fails' || scenario === 'stale-revision';
  let askFails = scenario === 'timeout';

  return {
    sampleExchange: (language) => ['answered-with-sources', 'answered-with-clips', 'faq', 'limitation-personal', 'invalid-output', 'embed-blocked', 'withdrawn'].includes(scenario)
      ? [{ question: language === 'ms' ? 'Bagaimana panel sumber berfungsi?' : 'How does the source panel work?', answer: answerFor('preview-answer', language) }]
      : [],
    qada: {
      loadToday: () => act(() => scenario === 'read-error' ? fail('local_write_failed') :
        ok(todayState(plan, counts(), logs.find((item) => item.state === 'active')?.prayer ?? null, activeTimetable(), now))),
      estimate,
      parseDescription: () => act(() => scenario === 'assisted-ai-down' ? fail('provider_unavailable') :
        ok({ periods: [], quickCounts: { subuh: 10, isyak: 4 }, ambiguities: [{ field: 'subuh', phrase: 'two weeks', question: 'Confirm weekday coverage.' }] })),
      confirmQadaPlan: (draft) => act(() => {
        if (estimateFails) { estimateFails = false; return fail(scenario === 'stale-revision' ? 'stale_revision' : 'local_write_failed'); }
        if (draft.baseRevision !== (plan?.revision ?? null)) return fail('stale_revision');
        const result = estimate(draft);
        if (result.issues.some((issue) => issue.blocking)) return fail('validation_failed', false);
        plan = { planId: 'preview-plan', revision: (plan?.revision ?? 0) + 1, entries: draft.entries, targets: result.perPrayer,
          schedule: plan?.schedule ?? { slots: [], nextOverride: null, paused: false }, zone: null, coverageConfirmedAt: null, updatedAt: recordedAt };
        return ok(planSummary(plan, counts(), activeTimetable(), now));
      }),
      logCompletion: (input) => act<{ status: 'saved' | 'alreadySaved' }>(() => {
        if (logFails) { logFails = false; return fail('local_write_failed'); }
        if (logs.some(({ completionId }) => completionId === input.completionId)) return ok({ status: 'alreadySaved' });
        logs = [{ ...input, state: 'active', localDate: sampleDay, recordedAt }, ...logs];
        return ok({ status: 'saved' });
      }),
      undoCompletion: (id) => act<{ status: 'undone' | 'alreadyUndone' }>(() => {
        if (!logs.some((item) => item.completionId === id && item.state === 'active')) return ok({ status: 'alreadyUndone' });
        logs = logs.map((item) => item.completionId === id ? { ...item, state: 'undone' } : item);
        return ok({ status: 'undone' });
      }),
      listHistory: () => act(() => ok(logs)),
      updateSchedule: (updated, revision) => act(() => {
        if (!plan || plan.revision !== revision) return fail('stale_revision');
        slots = updated;
        plan = { ...plan, revision: revision + 1, schedule: { ...plan.schedule, slots } };
        return ok(planSummary(plan, counts(), activeTimetable(), now));
      }),
      chooseNext: (prayer) => act(() => {
        if (plan) plan = { ...plan, schedule: { ...plan.schedule, nextOverride: prayer } };
        return ok(nextPrayer(planSummary(plan, counts(), activeTimetable(), now).targets, counts(), null, prayer));
      }),
      restartPlan: () => act(() => { logs = logs.map((item) => ({ ...item, state: 'undone' as const })); return ok(undefined); }),
      deletePlan: () => act(() => { plan = undefined; logs = []; return ok(undefined); }),
    },
    reminders: {
      getReminderState: () => act(() => ok(reminder())),
      confirmCoverage: () => act(() => { availability = { status: 'covered', zone: 'WLY01', version: 'fixture', coveredTo: sampleDay }; return ok(reminder()); }),
      enablePush: () => act(() => { if (push === 'none' || push === 'setupFailed') push = 'active'; return ok(reminder()); }),
      disablePush: () => act(() => { if (push !== 'cancelPending' && push !== 'cancelFailed') push = 'none'; return ok(reminder()); }),
      snooze: (_id, minutes) => act(() => ok({ dueAt: new Date(now.getTime() + minutes * 60_000).toISOString() })),
      setQuietHours: (value) => act(() => { quietHours = value; return ok(reminder()); }),
      pause: (value) => act(() => { pausedUntil = value; if (push === 'active' || push === 'paused') push = value ? 'paused' : 'active'; return ok(reminder()); }),
    },
    tanya: {
      journeyHistory: (turns) => act(() => ok(turns.length < 2
        ? { periodLabel: 'Tingkatan 1–3', period: { years: 3, months: null, weeks: null }, approximateWeeks: 156, missedPerWeek: { subuh: null, zohor: null, asar: null, maghrib: null, isyak: null }, needsConfirmation: true, questions: [lang === 'en' ? 'In a week, roughly how many times did you miss each prayer?' : 'Dalam seminggu, lebih kurang berapa kali untuk setiap solat?'] }
        : { periodLabel: 'Tingkatan 1–3', period: { years: 3, months: null, weeks: null }, approximateWeeks: 156, missedPerWeek: { subuh: 3, zohor: null, asar: null, maghrib: null, isyak: 3 }, needsConfirmation: true, questions: [] })),
      journeyRoutine: () => act(() => ok({ busy: [{ weekday: 1, start: '12:00', end: '14:00' }, { weekday: 2, start: '08:00', end: '10:00' }], unclearCells: [] })),
      getSavePreference: async () => save,
      setTanyaSavePreference: (value) => act(() => { save = value; return ok(undefined); }),
      speechSupported: () => scenario !== 'no-speech',
      listen: (_, onText) => act(() => {
        if (scenario === 'mic-denied') return fail('unauthorized', false);
        const text = lang === 'en' ? 'How do I start a qada plan?' : 'Bagaimana saya mulakan pelan qada?';
        onText(text);
        return ok(text);
      }),
      stopListening: () => {},
      cancelListening: () => {},
      ask: (input) => act(() => {
        if (askFails) { askFails = false; return fail('provider_timeout'); }
        const answer = answerFor(input.messageId, input.answerLanguage);
        if (save === 'save' || answers.has(input.threadId)) {
          const messages = answers.get(input.threadId) ?? [];
          if (!messages.some((item) => item.answer.messageId === input.messageId)) {
            answers.set(input.threadId, [...messages, { question: input.question, answer }]);
          }
          if (!threads.some(({ threadId }) => threadId === input.threadId)) threads.unshift({
            threadId: input.threadId, title: input.question.slice(0, 60), lastActivityAt: recordedAt, saved: true,
          });
        }
        return ok(answer);
      }),
      listThreads: () => act(() => ok([...threads])),
      openThread: (id) => act(() => {
        const messages = answers.get(id);
        return messages ? ok({ summary: threads.find((item) => item.threadId === id), messages: messages.flatMap(({ question, answer }) =>
          [{ role: 'user', text: question }, { role: 'assistant', text: '', answer }]) }) : fail('not_found', false);
      }),
      deleteThread: (id) => act(() => {
        const index = threads.findIndex(({ threadId }) => threadId === id);
        if (index >= 0) threads.splice(index, 1);
        answers.delete(id);
        return ok(undefined);
      }),
      clearTanyaHistory: () => act(() => { threads.length = 0; answers.clear(); return ok(undefined); }),
    },
    sunnah: {
      loadDay: () => act(() => ok(view())),
      setFilters: (filters) => editDay(() => { day = sunnah.applyFilters(day, filters, cards, 'qadup-fixture'); deckActions.length = 0; }),
      selectCard: (cardId) => editDay(() => { const result = sunnah.select(day, cardId, now); day = result.rec; milestone = result.milestone; deckActions.push(result.action); }),
      skipCard: (cardId) => editDay(() => { const result = sunnah.skip(day, cardId); day = result.rec; deckActions.push(result.action); }),
      undoSelection: () => editDay(() => { const action = deckActions.pop(); if (action) day = sunnah.undo(day, action); milestone = null; }),
      dismissMilestone: (value) => editDay(() => { day = sunnah.dismissMilestone(day, value); milestone = null; }),
      startChecklist: () => editDay(() => { day = sunnah.startChecklist(day, now); milestone = null; }),
      markSunnahDone: (cardId) => editDay(() => { day = sunnah.markDone(day, cardId, now); }),
      undoSunnahDone: (cardId) => editDay(() => { day = sunnah.undoDone(day, cardId); }),
      removeChecklistItem: (cardId) => editDay(() => { day = sunnah.removeItem(day, cardId); }),
    },
    settings: {
      getLanguage: async () => lang,
      setLanguage: (value) => act(() => { lang = value; return ok(undefined); }),
      clearLocalData: async () => {
        const outcomes: Partial<Record<string, ClearLocalDataResult['push']>> = {
          'clear-push-cancelled': 'cancelled', 'clear-push-pending': 'pending', 'clear-push-failed': 'failed',
        };
        const cancellation = outcomes[scenario] ??
          (push === 'active' ? 'cancelled' : 'none');
        if (scenario === 'clear-local-failed') return { local: 'failed', push: cancellation };
        logs = []; plan = undefined; slots = []; save = null; threads.length = 0; answers.clear();
        day = sunnah.newDay(sampleDay, initialFilters, cards, 'qadup-fixture'); deckActions.length = 0; milestone = null;
        push = cancellation === 'pending' ? 'cancelPending' : cancellation === 'failed' ? 'cancelFailed' : 'none';
        quietHours = null; pausedUntil = null; lang = preferred;
        return { local: 'cleared', push: cancellation };
      },
    },
  };
}
