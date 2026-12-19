// Voice questions through the browser's own speech recognition (Web Speech API, TAN-02). No QadUp server call:
// the browser turns speech into text (Chrome/Edge send audio to Google, Safari to Apple). Listening starts only
// from the user's tap after consent; the transcript stays editable before sending.
import type { AppError, Lang, Result } from '@/lib/contracts/common';
import { appError } from './api';

export const MAX_SECONDS = 30;

interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionCtor = new () => Recognition;
const ctor = () => {
  const g = globalThis as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition;
};

/** False hides the voice button (e.g. Firefox). */
export const speechSupported = (): boolean => ctor() !== undefined;

let active: Recognition | null = null;

function errorFor(code: string): AppError | null {
  if (code === 'aborted') return null;
  if (code === 'not-allowed' || code === 'service-not-allowed') return appError('unauthorized', 'error.micPermissionDenied');
  if (code === 'no-speech') return appError('validation_failed', 'error.recordingEmpty');
  if (code === 'network') return appError('provider_unavailable', 'error.network');
  return appError('unsupported_media', 'error.micUnavailable');
}

/** Listens until stopListening, silence, an error or MAX_SECONDS; resolves with the final transcript. */
export function listen(lang: Lang, onText: (text: string) => void): Promise<Result<string>> {
  const Ctor = ctor();
  if (!Ctor) return Promise.resolve({ ok: false, error: appError('unsupported_media', 'error.recorderUnsupported') });
  active?.abort();
  return new Promise((resolve) => {
    const rec = new Ctor();
    rec.lang = lang === 'ms' ? 'ms-MY' : 'en-US';
    rec.interimResults = true;
    rec.continuous = true;
    let text = '';
    let failed: AppError | null = null;
    const timer = setTimeout(() => rec.stop(), MAX_SECONDS * 1000);
    rec.onresult = (e) => { text = Array.from(e.results, (r) => r[0].transcript).join(''); onText(text); };
    rec.onerror = (e) => { failed ??= errorFor(e.error); };
    rec.onend = () => {
      clearTimeout(timer);
      if (active === rec) active = null;
      if (failed) resolve({ ok: false, error: failed });
      else if (!text.trim()) resolve({ ok: false, error: appError('validation_failed', 'error.recordingEmpty') });
      else resolve({ ok: true, value: text.trim() });
    };
    active = rec;
    try { rec.start(); }
    catch { clearTimeout(timer); active = null; resolve({ ok: false, error: appError('unsupported_media', 'error.micUnavailable') }); }
  });
}

/** Stops listening; listen() resolves with what was heard. */
export function stopListening(): void { active?.stop(); }

/** Discards immediately; the caller ignores the result. */
export function cancelListening(): void {
  const a = active;
  active = null;
  if (a) { a.onresult = null; a.abort(); }
}
