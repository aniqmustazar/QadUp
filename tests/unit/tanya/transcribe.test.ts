import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/tanya/transcribe/route';
import { TRANSCRIBE_MAX_BYTES } from '@/lib/contracts/tanya';

// T3 owns the guard; here it lets every request through and maps categories to bodies.
vi.mock('@/lib/server/guard', () => ({
  guardRequest: async () => ({ ok: true, body: null, clientKey: 'test' }),
  errorResponse: (category: string) => Response.json({ error: { category } }, { status: 400 }),
}));
const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn(async () => 'Macam mana nak qada subuh? What is the niat?') }));
vi.mock('@/lib/server/ilmu', async (orig) => ({ ...(await orig<typeof import('@/lib/server/ilmu')>()), ilmuTranscribe: transcribe }));

function request(fields: Record<string, string>, audio: Blob | null) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.set(k, v));
  if (audio) form.set('audio', audio, 'audio');
  return new Request('http://localhost/api/tanya/transcribe', { method: 'POST', body: form });
}
const clip = (bytes: number, type = 'audio/webm;codecs=opus') => new Blob([new Uint8Array(bytes)], { type });
const category = async (res: Response) => ((await res.json()) as { error?: { category: string } }).error?.category;

describe('POST /api/tanya/transcribe', () => {
  beforeEach(() => transcribe.mockClear());

  it('consent missing → consent_required, audio never reaches ILMU', async () => {
    expect(await category(await POST(request({ durationSec: '5' }, clip(1000))))).toBe('consent_required');
    expect(transcribe).not.toHaveBeenCalled();
  });
  it('file over 3 MB → payload_too_large', async () => {
    expect(await category(await POST(request({ consent: 'true', durationSec: '5' }, clip(TRANSCRIBE_MAX_BYTES + 1))))).toBe('payload_too_large');
    expect(transcribe).not.toHaveBeenCalled();
  });
  it('unsupported type → unsupported_media', async () => {
    expect(await category(await POST(request({ consent: 'true', durationSec: '5' }, clip(1000, 'video/avi'))))).toBe('unsupported_media');
  });
  it('duration over 30 s or an unknown field → validation_failed', async () => {
    expect(await category(await POST(request({ consent: 'true', durationSec: '31' }, clip(1000))))).toBe('validation_failed');
    expect(await category(await POST(request({ consent: 'true', durationSec: '5', extra: 'x' }, clip(1000))))).toBe('validation_failed');
  });
  it('valid clip → transcript with a mixed-language tag', async () => {
    const res = await POST(request({ consent: 'true', durationSec: '12' }, clip(410_000)));
    expect(await res.json()).toEqual({ transcript: 'Macam mana nak qada subuh? What is the niat?', detectedLanguage: 'mixed' });
  });
});
