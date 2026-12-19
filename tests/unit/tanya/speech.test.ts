import { afterEach, describe, expect, it, vi } from 'vitest';
import { listen, speechSupported } from '@/lib/tanya/speech';

// Fake recognition: replays `events` on start(): a transcript string or `{ error }`.
const fake = (events: (string | { error: string })[]) => class {
  lang = '';
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  start() {
    for (const e of events) { if (typeof e === 'string') this.onresult?.({ results: [[{ transcript: e }]] }); else this.onerror?.(e); }
    this.onend?.();
  }
  stop() {}
  abort() {}
};

afterEach(() => vi.unstubAllGlobals());

describe('browser speech recognition', () => {
  it('unsupported browser → no voice button, listen refuses', async () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    expect(speechSupported()).toBe(false);
    expect(await listen('en', () => {})).toMatchObject({ ok: false, error: { messageKey: 'error.recorderUnsupported' } });
  });
  it('streams interim text and resolves with the trimmed final transcript (webkit prefix)', async () => {
    vi.stubGlobal('webkitSpeechRecognition', fake(['Macam mana', 'Macam mana nak qada subuh ']));
    expect(speechSupported()).toBe(true);
    const seen: string[] = [];
    expect(await listen('ms', (t) => seen.push(t))).toEqual({ ok: true, value: 'Macam mana nak qada subuh' });
    expect(seen).toEqual(['Macam mana', 'Macam mana nak qada subuh ']);
  });
  it('mic denied and silence map to the existing error keys', async () => {
    vi.stubGlobal('SpeechRecognition', fake([{ error: 'not-allowed' }]));
    expect(await listen('en', () => {})).toMatchObject({ ok: false, error: { messageKey: 'error.micPermissionDenied' } });
    vi.stubGlobal('SpeechRecognition', fake([]));
    expect(await listen('en', () => {})).toMatchObject({ ok: false, error: { messageKey: 'error.recordingEmpty' } });
  });
});
