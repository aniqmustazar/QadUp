import { afterEach, describe, expect, it, vi } from 'vitest';
import { geminiChat } from '@/lib/server/gemini';
import { chatWithRepair, type JsonFormat } from '@/lib/server/ilmu';

const format: JsonFormat = { name: 'qada_parse', schema: { $schema: 'x', type: 'object' } };
const signal = new AbortController().signal;
const msgs = [{ role: 'system' as const, content: 'sys' }, { role: 'user' as const, content: 'hi' }];

afterEach(() => vi.unstubAllGlobals());

describe('geminiChat', () => {
  it('sends the schema and returns the JSON text, which chatWithRepair parses', async () => {
    const fetch = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }));
    vi.stubGlobal('fetch', fetch);
    const out = await chatWithRepair(geminiChat, msgs, format, signal, (raw) => ({ ok: true, value: JSON.parse(raw) }));
    expect(out).toEqual({ ok: true, value: { a: 1 } });
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.generationConfig).toMatchObject({ responseMimeType: 'application/json', responseJsonSchema: { type: 'object' } });
    expect(body.generationConfig.responseJsonSchema).not.toHaveProperty('$schema');
    expect(body.systemInstruction.parts[0].text).toBe('sys');
  });
  it('429 → rate_limited', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
    expect(await chatWithRepair(geminiChat, msgs, format, signal, () => ({ ok: true, value: 1 }))).toEqual({ ok: false, category: 'rate_limited' });
  });
  it('5xx → provider_unavailable, abort → provider_timeout', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    await expect(geminiChat(msgs, format, signal)).rejects.toMatchObject({ category: 'provider_unavailable' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('t', 'TimeoutError'); }));
    await expect(geminiChat(msgs, format, signal)).rejects.toMatchObject({ category: 'provider_timeout' });
  });
});
