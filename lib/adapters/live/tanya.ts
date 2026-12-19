// Live TanyaPort (TAN-01–TAN-07). Saved threads go to IndexedDB through chatRepo; unsaved threads live only in
// this module's memory and vanish on reload or tab close (TAN-07). Never imports dev/**.
import manifest from '@/content/manifest.json';
import type { Result } from '@/lib/contracts/common';
import type { SourceRef, TanyaAnswer, TanyaSavePreference, TanyaThreadSummary } from '@/lib/contracts/tanya';
import * as chatRepo from '@/lib/db/chatRepo';
import * as prefsRepo from '@/lib/db/prefsRepo';
import type { TanyaMessageRecord, TanyaThreadRecord } from '@/lib/db/schema';
import type { TanyaPort } from '@/lib/ports';
import { appError, journeyHistory, journeyRoutine, postTanyaAnswer, postTranscribe } from '@/lib/tanya/api';
import { cancelRecording, durationOf, startRecording, stopRecording } from '@/lib/tanya/recorder';

type Thread = { thread: TanyaThreadRecord; messages: TanyaMessageRecord[] };
export interface TanyaThreadView { summary: TanyaThreadSummary; messages: TanyaMessageRecord[] }   // openThread value

const CONTEXT_TURNS = 6;
const CONTEXT_CHARS = 6000;

const memoryThreads = new Map<string, Thread>();             // saving off: tab memory only
const threadModes = new Map<string, 'saved' | 'memory'>();   // fixed when the thread starts (TAN-06)
let tabSavePref: TanyaSavePreference = null;                 // honours the choice for this tab if the write fails

const ok = <T>(value: T): Result<T> => ({ ok: true, value });

function localFailure(e: unknown): Result<never> {
  const quota = (e as DOMException)?.name === 'QuotaExceededError';
  return { ok: false, error: appError(quota ? 'local_quota_exceeded' : 'local_write_failed') };
}

async function readSavePreference(): Promise<TanyaSavePreference> {
  if (tabSavePref) return tabSavePref;
  try { return (await prefsRepo.get())?.tanyaSave ?? null; } catch { return null; }
}

/** Loads a thread from memory or IndexedDB and pins its mode; a new thread takes the current preference. */
async function loadThread(threadId: string): Promise<{ mode: 'saved' | 'memory'; data: Thread | null } | null> {
  const known = threadModes.get(threadId);
  if (known === 'memory') return { mode: 'memory', data: memoryThreads.get(threadId) ?? null };
  const saved = await chatRepo.getThread(threadId);
  if (saved || known === 'saved') return { mode: 'saved', data: saved };
  const pref = await readSavePreference();
  if (!pref) return null;   // TAN-06: Send waits for a choice
  const mode = pref === 'save' ? 'saved' : 'memory';
  threadModes.set(threadId, mode);
  return { mode, data: null };
}

/** Up to 6 earlier turns of this thread, newest kept, ≤ 6,000 chars (TAN-07). Fallback replies are not context. */
function contextOf(messages: TanyaMessageRecord[], excludeId: string) {
  const turns = messages
    .filter((m) => m.messageId !== excludeId && m.messageId !== `${excludeId}:a` && (m.role === 'user' || m.status === 'answered'))
    .map((m) => ({ role: m.role, text: m.text.slice(0, CONTEXT_CHARS) }))
    .slice(-CONTEXT_TURNS);
  while (turns.reduce((n, t) => n + t.text.length, 0) > CONTEXT_CHARS) turns.shift();
  return turns;
}

/** ADR-12: snapshots keep saved evidence readable during outages and after catalog changes. */
function citationSnapshots(answer: TanyaAnswer): TanyaMessageRecord['citations'] {
  const citations = answer.status === 'answered' ? answer.citations : answer.status === 'faq' ? answer.faq.citations : [];
  return citations.map((c) => ({
    marker: c.marker,
    sourceIds: c.sources.map((s) => s.sourceId),
    // The schema keeps one snapshot per marker; the full source list stays in `answer` (request to T0).
    snapshot: { ...pickSnapshot(c.sources[0]), catalogVersion: manifest.catalogVersion },
  }));
}

const pickSnapshot = ({ title, publisher, excerpt, url, language, publishedAt }: SourceRef) => ({ title, publisher, excerpt, url, language, publishedAt });

function assistantText(answer: TanyaAnswer): string {
  return answer.status === 'answered' || answer.status === 'general' ? answer.text : answer.status === 'faq' ? answer.faq.answer : '';
}

async function store(mode: 'saved' | 'memory', thread: TanyaThreadRecord, messages: TanyaMessageRecord[]) {
  if (mode === 'saved') return chatRepo.putMessages(thread, messages);
  const byId = new Map((memoryThreads.get(thread.threadId)?.messages ?? []).map((m) => [m.messageId, m]));
  messages.forEach((m) => byId.set(m.messageId, m));
  memoryThreads.set(thread.threadId, { thread, messages: [...byId.values()].sort((a, b) => a.seq - b.seq) });
}

export const tanyaPort: TanyaPort = {
  getSavePreference: readSavePreference,
  journeyHistory,
  journeyRoutine,

  async setTanyaSavePreference(p) {
    tabSavePref = p;   // applies to new threads; existing threads keep their mode
    try { await prefsRepo.update({ tanyaSave: p }); return ok(undefined); }
    catch (e) { return localFailure(e); }
  },

  startRecording,
  stopRecording,
  cancelRecording,

  async transcribe(audio, consent) {
    const durationSec = durationOf(audio);
    if (consent !== true) return { ok: false, error: appError('consent_required') };
    if (durationSec === undefined) return { ok: false, error: appError('validation_failed', 'error.recordingEmpty') };
    return postTranscribe(audio, durationSec);
  },

  async ask(input) {
    let loaded: Awaited<ReturnType<typeof loadThread>>;
    try { loaded = await loadThread(input.threadId); } catch (e) { return localFailure(e); }
    if (!loaded) return { ok: false, error: appError('validation_failed', 'error.tanyaSaveChoiceRequired') };

    const now = new Date().toISOString();
    const existing = loaded.data?.messages ?? [];
    const previous = existing.find((m) => m.messageId === input.messageId);    // a retry reuses the same IDs
    const seq = previous?.seq ?? existing.reduce((n, m) => Math.max(n, m.seq + 1), 0);
    const thread: TanyaThreadRecord = loaded.data?.thread
      ? { ...loaded.data.thread, lastActivityAt: now }
      : { threadId: input.threadId, title: input.question.slice(0, 60), createdAt: now, lastActivityAt: now, language: input.answerLanguage };
    // shortcut: inputMode is always 'typed' until TanyaAskInput carries it (request to T0).
    const user: TanyaMessageRecord = { messageId: input.messageId, threadId: input.threadId, seq, role: 'user', text: input.question, inputMode: 'typed', status: 'pending' };

    try { await store(loaded.mode, thread, [user]); } catch (e) { return localFailure(e); }

    const result = await postTanyaAnswer({
      requestId: input.messageId, question: input.question, context: contextOf(existing, input.messageId),
      answerLanguage: input.answerLanguage, appLanguage: input.appLanguage, catalogVersion: manifest.catalogVersion,
    });
    const status = !result.ok ? 'failed' : ['answered', 'general'].includes(result.value.status) ? 'answered' : 'fallback';
    const messages: TanyaMessageRecord[] = [{ ...user, status }];
    if (result.ok) {
      messages.push({
        messageId: result.value.messageId, threadId: input.threadId, seq: seq + 1, role: 'assistant',
        text: assistantText(result.value), inputMode: 'typed', status, answer: result.value, citations: citationSnapshots(result.value),
      });
    }
    // shortcut: a failed save after an answer still returns the answer (TAN-07 shows it); the port has no
    // "not saved" flag yet (request to T0), so the UI cannot show the notice until that lands.
    try { await store(loaded.mode, thread, messages); }
    catch { /* answer still shown */ }
    return result;
  },

  async listThreads() {
    try {
      const saved = (await chatRepo.listThreads()).map((t): TanyaThreadSummary => ({ threadId: t.threadId, title: t.title, lastActivityAt: t.lastActivityAt, saved: true }));
      const memory = [...memoryThreads.values()].map(({ thread: t }): TanyaThreadSummary => ({ threadId: t.threadId, title: t.title, lastActivityAt: t.lastActivityAt, saved: false }));
      return ok([...saved, ...memory].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt)));
    } catch (e) { return localFailure(e); }
  },

  async openThread(threadId) {
    try {
      const memory = memoryThreads.get(threadId);
      const data = memory ?? await chatRepo.getThread(threadId);
      if (!data) return { ok: false, error: appError('not_found', 'error.threadNotFound') };
      threadModes.set(threadId, memory ? 'memory' : 'saved');
      const { thread: t, messages } = data;
      const view: TanyaThreadView = { summary: { threadId: t.threadId, title: t.title, lastActivityAt: t.lastActivityAt, saved: !memory }, messages };
      return ok(view);
    } catch (e) { return localFailure(e); }
  },

  async deleteThread(threadId) {
    memoryThreads.delete(threadId);
    threadModes.delete(threadId);
    try { await chatRepo.deleteThread(threadId); return ok(undefined); }
    catch (e) { return localFailure(e); }
  },

  async clearTanyaHistory() {
    memoryThreads.clear();
    threadModes.clear();
    try { await chatRepo.clearAll(); return ok(undefined); }
    catch (e) { return localFailure(e); }
  },
};
