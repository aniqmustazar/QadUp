// ILMU output is untrusted data (05 §9). Schema plus ID, marker and URL checks (ADR-09, TAN-03).
import { IlmuAnswerSchema, type IlmuAnswer } from '@/lib/contracts/tanya';

export type Checked<T> = { ok: true; value: T } | { ok: false; problem: string };

const URL_PATTERN = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|my|org|net|gov|edu|io)\b/i;

export function parseJson(raw: string): Checked<unknown> {
  try { return { ok: true, value: JSON.parse(raw) }; }
  catch { return { ok: false, problem: 'reply is not valid JSON' }; }
}

export function validateIlmuAnswer(
  raw: string, allowed: { sources: ReadonlySet<string>; videos: ReadonlySet<string> },
): Checked<IlmuAnswer> {
  const json = parseJson(raw);
  if (!json.ok) return json;
  const parsed = IlmuAnswerSchema.safeParse(json.value);
  if (!parsed.success) return { ok: false, problem: `schema mismatch at ${parsed.error.issues[0]?.path.join('.') || 'root'}` };
  const a = parsed.data;

  const badVideo = a.videoIds.find((id) => !allowed.videos.has(id));
  if (badVideo) return { ok: false, problem: `videoIds contains an ID that is not allowed: ${badVideo}` };
  if (a.status !== 'answered') return { ok: true, value: a };  // the model's text is not shown on fallback paths

  if (URL_PATTERN.test(a.answer) || URL_PATTERN.test(a.reason)) return { ok: false, problem: 'text must not contain URLs or domains' };
  const claimMarkers = a.claimSourceIds.map((c) => c.marker);
  if (new Set(claimMarkers).size !== claimMarkers.length) return { ok: false, problem: 'each marker may appear once in claimSourceIds' };
  const badSource = a.claimSourceIds.flatMap((c) => c.sourceIds).find((id) => !allowed.sources.has(id));
  if (badSource) return { ok: false, problem: `claimSourceIds contains an ID that is not allowed: ${badSource}` };

  const textMarkers = new Set([...a.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  if (textMarkers.size === 0) return { ok: false, problem: 'an answered reply needs at least one [n] marker' };
  const missingClaim = [...textMarkers].find((n) => !claimMarkers.includes(n));
  if (missingClaim !== undefined) return { ok: false, problem: `marker [${missingClaim}] has no claimSourceIds entry` };
  const missingMarker = claimMarkers.find((n) => !textMarkers.has(n));
  if (missingMarker !== undefined) return { ok: false, problem: `claimSourceIds marker ${missingMarker} does not appear in the answer text` };
  return { ok: true, value: a };
}
