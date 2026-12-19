import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonFormat } from '@/lib/server/ai';

const format: JsonFormat = { name: 'qada_parse', schema: { type: 'object' } };
const signal = new AbortController().signal;
const msgs = [{ role: 'system' as const, content: 'sys' }, { role: 'user' as const, content: 'hi' }];
const reply = (content: string) => Response.json({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] });

beforeEach(() => { vi.stubEnv('NEBIUS_API_KEY', 'test-key'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
const load = async () => (await import('@/lib/server/nebius')).nebiusChat;
// Fresh module per test (the client caches fetch), so chatWithRepair must come from the same module graph.
const chatWithRepair = async (...args: Parameters<typeof import('@/lib/server/ai').chatWithRepair>) => (await import('@/lib/server/ai')).chatWithRepair(...args);

describe('nebiusChat', () => {
  it('sends the JSON schema and the parsed reply comes back through chatWithRepair', async () => {
    const fetch = vi.fn(async () => reply('{"a":1}'));
    vi.stubGlobal('fetch', fetch);
    const out = await chatWithRepair(await load(), msgs, format, signal, (raw) => ({ ok: true, value: JSON.parse(raw) }));
    expect(out).toEqual({ ok: true, value: { a: 1 } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toBe('https://api.tokenfactory.us-north1.nebius.com/v1/chat/completions');
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'nvidia/Nemotron-3.5-Super-VL', response_format: { type: 'json_schema' } });
  });
  it('429 → rate_limited, 5xx → provider_unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'slow down' } }, { status: 429 })));
    expect(await chatWithRepair(await load(), msgs, format, signal, () => ({ ok: true, value: 1 }))).toEqual({ ok: false, category: 'rate_limited' });
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'down' } }, { status: 503 })));
    await expect((await load())(msgs, format, signal)).rejects.toMatchObject({ category: 'provider_unavailable' });
  });
  it('qada parse: thinking off and capped tokens; NEBIUS_TEXT_MODEL for text, NEBIUS_MODEL for images', async () => {
    vi.stubEnv('NEBIUS_TEXT_MODEL', 'text-model');
    const fetch = vi.fn(async () => reply('{}'));
    vi.stubGlobal('fetch', fetch);
    const chat = await load();
    await chat(msgs, { ...format, maxTokens: 1000 }, signal);
    await chat([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:' } }] }], { name: 'journey_routine', schema: {} }, signal);
    const [text, image] = fetch.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));
    expect(text).toMatchObject({ model: 'text-model', max_tokens: 1000, chat_template_kwargs: { enable_thinking: false } });
    expect(image.model).toBe('nvidia/Nemotron-3.5-Super-VL');
    expect(image).not.toHaveProperty('chat_template_kwargs');
  });
  it('NEBIUS_TEXT_MODEL unset falls back to NEBIUS_MODEL', async () => {
    vi.stubEnv('NEBIUS_MODEL', 'vision-model');
    expect((await import('@/lib/server/nebius')).modelFor(msgs)).toBe('vision-model');
  });
});
