// ILMU runtime API through the OpenAI-compatible SDK (Stack §4, design 04 §10). Server only.
// Never log question text, transcripts or model output here (06 §11).
import 'server-only';
import OpenAI, { APIConnectionTimeoutError, APIUserAbortError, RateLimitError } from 'openai';

// Image parts are user-only and used by the Nebius vision model (Tanya journey timetable).
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage = { role: 'system' | 'assistant'; content: string } | { role: 'user'; content: string | ContentPart[] };
export interface JsonFormat { name: 'tanya_answer' | 'tanya_general' | 'qada_parse' | 'journey_history' | 'journey_routine'; schema: Record<string, unknown> }
/** Returns the raw message content; throws IlmuError. */
export type ChatFn = (messages: ChatMessage[], format: JsonFormat, signal: AbortSignal) => Promise<string>;
export type IlmuFailure = 'provider_timeout' | 'provider_unavailable' | 'rate_limited';

export class IlmuError extends Error {
  constructor(readonly category: IlmuFailure) { super(category); }
}

// G-04: documented per-request suppression for chat completions; transcription support is unconfirmed.
const NO_CAPTURE = { 'X-ILMU-No-Capture': 'true' };

/** `fixture` reads tests/fixtures/ilmu/** and is refused in production (guide §7.2). */
export function ilmuMode(): 'live' | 'fixture' {
  const mode = process.env.ILMU_MODE;
  if (mode === 'live') return 'live';
  if (mode === 'fixture' && process.env.NEXT_PUBLIC_APP_ENV !== 'production') return 'fixture';
  throw new Error('ILMU_MODE must be "live" in production, or "fixture" outside production');
}

let client: OpenAI | null = null;
function live(): OpenAI {
  client ??= new OpenAI({
    apiKey: process.env.ILMU_API_KEY,
    baseURL: process.env.ILMU_BASE_URL,
    maxRetries: 0,                      // the caller owns the single repair retry and the 20 s budget
    defaultHeaders: NO_CAPTURE,
  });
  return client;
}

export function classify(e: unknown): IlmuError {
  if (e instanceof IlmuError) return e;
  if (e instanceof RateLimitError) return new IlmuError('rate_limited');
  if (e instanceof APIUserAbortError || e instanceof APIConnectionTimeoutError || (e as Error)?.name === 'AbortError' || (e as Error)?.name === 'TimeoutError') {
    return new IlmuError('provider_timeout');
  }
  return new IlmuError('provider_unavailable');
}

/** Fixture file `tests/fixtures/ilmu/<name>.json`: `{ "content": ... }` or `{ "error": "<IlmuFailure>" }`. */
async function fixture(name: string): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  const f = JSON.parse(await readFile(`${process.cwd()}/tests/fixtures/ilmu/${name}.json`, 'utf8')) as { content?: unknown; error?: IlmuFailure };
  if (f.error) throw new IlmuError(f.error);
  return typeof f.content === 'string' ? f.content : JSON.stringify(f.content);
}

export const ilmuChat: ChatFn = async (messages, format, signal) => {
  try {
    if (ilmuMode() === 'fixture') return await fixture(format.name);
    const res = await live().chat.completions.create({
      model: process.env.ILMU_CHAT_MODEL ?? 'ilmu-mini-v3.3',
      messages,
      temperature: 0.2,
      response_format: { type: 'json_schema', json_schema: { name: format.name, schema: format.schema } },
    }, { signal });
    return res.choices[0]?.message?.content ?? '';
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('ILMU_MODE')) throw e;   // misconfiguration → route returns internal
    throw classify(e);
  }
};

/** Audio is passed straight through; nothing is written to disk or logged. */
export async function ilmuTranscribe(file: File, signal: AbortSignal): Promise<string> {
  try {
    if (ilmuMode() === 'fixture') return await fixture('transcribe');
    const res = await live().audio.transcriptions.create({
      file,
      model: process.env.ILMU_ASR_MODEL ?? 'ilmu-asr-v4.2',
      response_format: 'json',
    }, { signal });
    return res.text ?? '';
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('ILMU_MODE')) throw e;
    throw classify(e);
  }
}

/**
 * Calls ILMU, validates, and on a failed check asks once for a corrected reply (ADR-09).
 * One `signal` bounds both attempts, so latency stays within the route's budget.
 */
export async function chatWithRepair<T>(
  chat: ChatFn, messages: ChatMessage[], format: JsonFormat, signal: AbortSignal,
  validate: (raw: string) => { ok: true; value: T } | { ok: false; problem: string },
): Promise<{ ok: true; value: T } | { ok: false; category: IlmuFailure | 'provider_invalid_output' }> {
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

// ILMU does not auto-detect language (speech-to-text docs), so tag the transcript with a word-list guess.
const MS_WORDS = new Set(['saya', 'apa', 'macam', 'mana', 'nak', 'boleh', 'tak', 'tidak', 'yang', 'dan', 'ini', 'itu', 'solat', 'dengan', 'untuk', 'ke', 'di', 'ada', 'kalau', 'bagaimana', 'adakah', 'berapa', 'kena', 'buat', 'sudah', 'dah']);
const EN_WORDS = new Set(['the', 'what', 'how', 'is', 'are', 'can', 'i', 'do', 'does', 'to', 'and', 'of', 'when', 'should', 'my', 'it', 'for', 'with', 'about', 'which']);
export function guessTranscriptLanguage(text: string): 'ms' | 'en' | 'mixed' {
  const words = text.toLowerCase().split(/[^\p{L}]+/u);
  const ms = words.filter((w) => MS_WORDS.has(w)).length;
  const en = words.filter((w) => EN_WORDS.has(w)).length;
  if (ms && en) return 'mixed';
  return en > ms ? 'en' : 'ms';
}
