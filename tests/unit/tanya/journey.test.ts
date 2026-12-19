import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatFn } from '@/lib/server/ai';
import { extractHistory, extractRoutine } from '@/lib/server/journey';
import { POST } from '@/app/api/tanya/journey/route';

vi.mock('@/lib/server/guard', async () => {
  const { JourneyRequestSchema } = await import('@/lib/contracts/journey');
  return {
    guardJson: async (req: Request) => {
      const parsed = JourneyRequestSchema.safeParse(await req.json());
      return parsed.success ? { ok: true, body: parsed.data, clientKey: 't' } : { ok: false, response: Response.json({ error: { category: 'validation_failed' } }, { status: 400 }) };
    },
    errorResponse: (category: string) => Response.json({ error: { category } }, { status: 400 }),
  };
});
const ai = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock('@/lib/server/ai', async (original) => ({ ...await original<object>(), aiChat: ai.chat }));

const none = { subuh: null, zohor: null, asar: null, maghrib: null, isyak: null };
const history = (over: object) => JSON.stringify({ periodLabel: 'Tingkatan 1–3', period: { years: 3, months: null, weeks: null }, missedPerWeek: none, needsConfirmation: true, questions: [], ...over });
const post = (body: object) => POST(new Request('http://localhost/api/tanya/journey', { method: 'POST', body: JSON.stringify(body) }));

describe('history extraction', () => {
  it('"selalu" → questions and no number, even if the model guessed one', async () => {
    const chat: ChatFn = async () => history({ missedPerWeek: { ...none, subuh: 5 } });
    const out = await extractHistory([{ role: 'user', text: 'Masa Tingkatan 1 sampai 3, saya selalu tertinggal Subuh dan Isyak.' }], 'ms', chat);
    expect(out.ok && out.value).toMatchObject({ missedPerWeek: none, needsConfirmation: true, approximateWeeks: 156 });
    expect(out.ok && out.value.questions.length).toBeGreaterThan(0);
  });
  it('a clear answer keeps the numbers; weeks are computed in code (3 years → 156)', async () => {
    const chat: ChatFn = async () => history({ missedPerWeek: { ...none, subuh: 3, isyak: 3 } });
    const out = await extractHistory([{ role: 'user', text: 'Selalu tertinggal Subuh dan Isyak' }, { role: 'assistant', text: 'Berapa kali seminggu?' }, { role: 'user', text: 'Lebih kurang tiga kali setiap satu.' }], 'ms', chat);
    expect(out.ok && out.value).toMatchObject({ approximateWeeks: 156, missedPerWeek: { subuh: 3, isyak: 3, zohor: null } });
  });
  it('8 per week is rejected (repair once, then invalid output)', async () => {
    const out = await extractHistory([{ role: 'user', text: '8 kali' }], 'en', async () => history({ missedPerWeek: { ...none, subuh: 8 } }));
    expect(out).toEqual({ ok: false, category: 'provider_invalid_output' });
  });
});

describe('routine extraction', () => {
  it('sends the image as an image part; rejects 25:00 / weekday 8 / reversed intervals', async () => {
    const chat = vi.fn<ChatFn>(async () => JSON.stringify({ busy: [{ weekday: 1, start: '12:00', end: '14:00' }], unclearCells: [] }));
    const ok = await extractRoutine({ image: 'data:image/png;base64,AAAA' }, 'ms', chat);
    expect(ok).toEqual({ ok: true, value: { busy: [{ weekday: 1, start: '12:00', end: '14:00' }], unclearCells: [] } });
    expect(JSON.stringify(chat.mock.calls[0][0][1].content)).toContain('"type":"image_url"');
    for (const bad of [{ weekday: 1, start: '12:00', end: '25:00' }, { weekday: 8, start: '12:00', end: '13:00' }, { weekday: 1, start: '14:00', end: '12:00' }]) {
      expect(await extractRoutine({ text: 'x' }, 'en', async () => JSON.stringify({ busy: [bad], unclearCells: [] }))).toEqual({ ok: false, category: 'provider_invalid_output' });
    }
  });
});

describe('POST /api/tanya/journey', () => {
  beforeEach(() => ai.chat.mockReset());
  it('rejects a non-image data URL, and image + text together', async () => {
    expect(await post({ step: 'routine', lang: 'ms', image: 'data:text/html;base64,AAAA' }).then((r) => r.status)).toBe(400);
    expect((await (await post({ step: 'routine', lang: 'ms', image: 'data:image/png;base64,AAAA', text: 'x' })).json()).error.category).toBe('validation_failed');
    expect(ai.chat).not.toHaveBeenCalled();
  });
  it('model failure → error category (the client keeps its draft)', async () => {
    const { AiError } = await import('@/lib/server/ai');
    const chat: ChatFn = async () => { throw new AiError('provider_timeout'); };
    expect(await extractHistory([{ role: 'user', text: 'hi' }], 'en', chat)).toEqual({ ok: false, category: 'provider_timeout' });
  });
});

describe('Nebius client with an image (mocked fetch)', () => {
  const reply = (content: string) => Response.json({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] });
  beforeEach(() => vi.stubEnv('NEBIUS_API_KEY', 'test-key'));
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
  const load = async () => [(await import('@/lib/server/nebius')).nebiusChat, (await import('@/lib/server/journey')).extractRoutine] as const;
  it('good image reply → routine; 429 → rate_limited; timeout → provider_timeout', async () => {
    const fetch = vi.fn(async () => reply(JSON.stringify({ busy: [{ weekday: 1, start: '12:00', end: '14:00' }], unclearCells: [] })));
    vi.stubGlobal('fetch', fetch);
    let [chat, routine] = await load();
    expect(await routine({ image: 'data:image/png;base64,AAAA' }, 'ms', chat)).toMatchObject({ ok: true, value: { busy: [{ weekday: 1 }] } });
    const sent = JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } });
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'slow' } }, { status: 429 })));
    [chat, routine] = await load();
    expect(await routine({ text: 'x' }, 'ms', chat)).toEqual({ ok: false, category: 'rate_limited' });
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))));
    [chat, routine] = await load();
    expect(await routine({ text: 'x' }, 'ms', chat, 50)).toEqual({ ok: false, category: 'provider_timeout' });
  });
});
