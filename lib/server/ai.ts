// Provider-neutral AI chat (Stack §4, design 04 §10). Chat goes to Nebius; AI_MODE=fixture (tests/dev) reads tests/fixtures/ai.
// Never log question text or model output here (06 §11). Server only.
import 'server-only';
import { APIConnectionTimeoutError, APIUserAbortError, RateLimitError } from 'openai';
import { nebiusChat } from './nebius';

// Image parts are user-only and used by the Nebius vision model (Tanya journey timetable).
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage = { role: 'system' | 'assistant'; content: string } | { role: 'user'; content: string | ContentPart[] };
export interface JsonFormat { name: 'tanya_answer' | 'tanya_general' | 'qada_parse' | 'journey_history' | 'journey_routine'; schema: Record<string, unknown>; maxTokens?: number }
/** Returns the raw message content; throws AiError. */
export type ChatFn = (messages: ChatMessage[], format: JsonFormat, signal: AbortSignal) => Promise<string>;
export type AiFailure = 'provider_timeout' | 'provider_unavailable' | 'rate_limited';

export class AiError extends Error {
  constructor(readonly category: AiFailure) { super(category); }
}

/** `fixture` only outside production (guide §7.2); unset means live. */
export function aiMode(): 'live' | 'fixture' {
  return process.env.AI_MODE === 'fixture' && process.env.NEXT_PUBLIC_APP_ENV !== 'production' ? 'fixture' : 'live';
}

export function classify(e: unknown): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof RateLimitError) return new AiError('rate_limited');
  if (e instanceof APIUserAbortError || e instanceof APIConnectionTimeoutError || (e as Error)?.name === 'AbortError' || (e as Error)?.name === 'TimeoutError') {
    return new AiError('provider_timeout');
  }
  return new AiError('provider_unavailable');
}

/** Fixture file `tests/fixtures/ai/<name>.json`: `{ "content": ... }` or `{ "error": "<AiFailure>" }`. */
async function fixture(name: string): Promise<string> {
  try {
    const { readFile } = await import('node:fs/promises');
    const f = JSON.parse(await readFile(`${process.cwd()}/tests/fixtures/ai/${name}.json`, 'utf8')) as { content?: unknown; error?: AiFailure };
    if (f.error) throw new AiError(f.error);
    return typeof f.content === 'string' ? f.content : JSON.stringify(f.content);
  } catch (e) { throw classify(e); }
}

export const aiChat: ChatFn = (messages, format, signal) => aiMode() === 'fixture' ? fixture(format.name) : nebiusChat(messages, format, signal);

/**
 * Calls the model, validates, and on a failed check asks once for a corrected reply (ADR-09).
 * One `signal` bounds both attempts, so latency stays within the route's budget.
 */
export async function chatWithRepair<T>(
  chat: ChatFn, messages: ChatMessage[], format: JsonFormat, signal: AbortSignal,
  validate: (raw: string) => { ok: true; value: T } | { ok: false; problem: string },
): Promise<{ ok: true; value: T } | { ok: false; category: AiFailure | 'provider_invalid_output' }> {
  let convo = messages;
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: string;
    try { raw = await chat(convo, format, signal); }
    catch (e) { return { ok: false, category: classify(e).category }; }
    const checked = validate(raw);
    if (checked.ok) return checked;
    convo = [...convo, { role: 'assistant', content: raw }, { role: 'user', content: `Your reply was rejected: ${checked.problem}. Reply again with only the corrected JSON object.` }];
  }
  return { ok: false, category: 'provider_invalid_output' };
}
