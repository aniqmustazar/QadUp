// POST /api/tanya/transcribe (TAN-02, 04 §5). Multipart: audio ≤ 3 MB, durationSec ≤ 30, consent=true.
// The audio is held only for this request: never written to disk, Firestore or logs.
import { TRANSCRIBE_MAX_BYTES, TranscribeFieldsSchema, type TranscribeResult } from '@/lib/contracts/tanya';
import { errorResponse, guardRequest } from '@/lib/server/guard';
import { aiTranscribe } from '@/lib/server/ai';
import { guessTranscriptLanguage, IlmuError } from '@/lib/server/ilmu';

export const maxDuration = 45;

const TRANSCRIBE_TIMEOUT_MS = 30_000;   // 06 §7
// ILMU reads the format from the file name extension (speech-to-text docs). G-03 confirms device formats.
const EXTENSION: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'mp4', 'audio/ogg': 'ogg' };

export async function POST(req: Request): Promise<Response> {
  const guard = await guardRequest(req, { route: 'tanya.transcribe', maxBytes: TRANSCRIBE_MAX_BYTES + 16 * 1024, rate: { limit: 10, windowSec: 60 } });
  if (!guard.ok) return guard.response;

  let form: FormData;
  try { form = await req.formData(); } catch { return errorResponse('validation_failed'); }
  if (form.get('consent') !== 'true') return errorResponse('consent_required');

  const audio = form.get('audio');
  const fields = Object.fromEntries([...form.entries()].filter(([key]) => key !== 'audio'));
  if (!(audio instanceof File) || !TranscribeFieldsSchema.safeParse(fields).success) return errorResponse('validation_failed');
  if (audio.size > TRANSCRIBE_MAX_BYTES) return errorResponse('payload_too_large');
  if (audio.size === 0) return errorResponse('validation_failed');
  const ext = EXTENSION[audio.type.split(';')[0].trim().toLowerCase()];
  if (!ext) return errorResponse('unsupported_media');

  try {
    const file = new File([audio], `audio.${ext}`, { type: audio.type });
    const transcript = (await aiTranscribe(file, AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS))).trim();
    // An empty transcript is a normal result: the UI shows "Could not hear clearly" with Retry or typing (06 §7).
    const body: TranscribeResult = { transcript, detectedLanguage: guessTranscriptLanguage(transcript) };
    return Response.json(body);
  } catch (e) {
    if (e instanceof IlmuError) return errorResponse(e.category, e.category === 'rate_limited' ? { retryAfterSec: 60 } : undefined);
    return errorResponse('internal');
  }
}
