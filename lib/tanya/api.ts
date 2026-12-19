// Client fetch helpers for the Tanya and assisted-entry routes (04 §5). Real failures return real ErrorCategory
// results; there is no fixture fallback on this path (guide §1.6).
import type { AppError, ErrorCategory, Lang, Result } from '@/lib/contracts/common';
import type { ParseProposal } from '@/lib/contracts/qada';
import type { HistoryResult, Routine } from '@/lib/contracts/journey';
import type { TanyaAnswer, TanyaAnswerRequest, TranscribeResult } from '@/lib/contracts/tanya';

const RETRYABLE: ReadonlySet<ErrorCategory> = new Set(['rate_limited', 'stale_revision', 'provider_timeout', 'provider_unavailable', 'provider_invalid_output', 'internal', 'local_write_failed']);

/** `messageKey` defaults to `error.<camelCaseCategory>`, e.g. `error.providerTimeout` (Ainin's catalogs). */
export function appError(category: ErrorCategory, messageKey = `error.${category.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}`): AppError {
  return { category, retryable: RETRYABLE.has(category), messageKey };
}

async function call<T>(url: string, init: RequestInit, unwrap: (body: unknown) => T): Promise<Result<T>> {
  let res: Response;
  try { res = await fetch(url, init); }
  catch { return { ok: false, error: appError('provider_unavailable', 'error.network') }; }   // offline or blocked
  const body: unknown = await res.json().catch(() => null);
  if (res.ok && body) return { ok: true, value: unwrap(body) };
  const error = (body as { error?: AppError } | null)?.error;
  if (error?.category) return { ok: false, error };
  return { ok: false, error: appError(res.status === 413 ? 'payload_too_large' : res.status === 429 ? 'rate_limited' : 'internal') };
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** POST /api/qada/parse. Used by T1's qada adapter. Never saves. */
export async function parseDescription(text: string): Promise<Result<ParseProposal>> {
  return call('/api/qada/parse', json({ text }), (b) => (b as { proposal: ParseProposal }).proposal);
}

/** POST /api/tanya/answer. */
export async function postTanyaAnswer(req: TanyaAnswerRequest): Promise<Result<TanyaAnswer>> {
  return call('/api/tanya/answer', json(req), (b) => b as TanyaAnswer);
}

/** POST /api/tanya/transcribe (multipart, consent=true). */
export async function postTranscribe(audio: Blob, durationSec: number): Promise<Result<TranscribeResult>> {
  const form = new FormData();
  form.set('audio', audio, 'audio');
  form.set('consent', 'true');
  form.set('durationSec', String(durationSec));
  return call('/api/tanya/transcribe', { method: 'POST', body: form }, (b) => b as TranscribeResult);
}

/** POST /api/tanya/journey, step "history". Never saves. */
export async function journeyHistory(turns: { role: 'user' | 'assistant'; text: string }[], lang: Lang): Promise<Result<HistoryResult>> {
  return call('/api/tanya/journey', json({ step: 'history', lang, turns }), (b) => (b as { history: HistoryResult }).history);
}

/** POST /api/tanya/journey, step "routine": a redacted, re-encoded image data URL or typed busy times. Never saves. */
export async function journeyRoutine(input: { image?: string; text?: string }, lang: Lang): Promise<Result<Routine>> {
  return call('/api/tanya/journey', json({ step: 'routine', lang, ...input }), (b) => (b as { routine: Routine }).routine);
}
