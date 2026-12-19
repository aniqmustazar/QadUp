import { describe, expect, it, vi } from 'vitest';
import proposalFixture from '../../fixtures/ai/qada_parse.json';
import { AiError } from '@/lib/server/ai';
import { parseQadaDescription, validateProposal } from '@/lib/server/qadaParse';

const text = 'Dua minggu Isnin to Jumaat tak solat subuh, plus 4 isyak separately';

describe('parseQadaDescription', () => {
  it('returns the proposal with ambiguities; unmentioned counts are absent, not 0', async () => {
    const out = await parseQadaDescription(text, '2027-03-20', async () => JSON.stringify(proposalFixture.content));
    expect(out).toMatchObject({ ok: true, value: { quickCounts: { isyak: 4 }, ambiguities: [{ field: 'periods[0].to' }] } });
    if (out.ok) expect(out.value.quickCounts).not.toHaveProperty('subuh');
  });
  it('rejects an impossible calendar date', () => {
    const bad = structuredClone(proposalFixture.content);
    bad.periods[0].to = '2027-02-30';
    expect(validateProposal(JSON.stringify(bad)).ok).toBe(false);
  });
  it('invalid output twice → provider_invalid_output (manual entry stays available)', async () => {
    expect(await parseQadaDescription(text, '2027-03-20', async () => '{"periods": "nope"}')).toEqual({ ok: false, category: 'provider_invalid_output' });
  });
  it('outage → provider_unavailable', async () => {
    expect(await parseQadaDescription(text, '2027-03-20', async () => { throw new AiError('provider_unavailable'); })).toEqual({ ok: false, category: 'provider_unavailable' });
  });
});

describe('local fast path (no AI call)', () => {
  const never = async (): Promise<string> => { throw new Error('AI must not be called'); };
  it.each([
    ['Subuh 30, Zohor 20, Asar 10', { subuh: 30, zohor: 20, asar: 10 }],
    ['30 subuh dan 20 isyak', { subuh: 30, isyak: 20 }],
    ['Fajr 5 times and Isha 2.', { subuh: 5, isyak: 2 }],
    ['solat maghrib 12 kali', { maghrib: 12 }],
  ])('%s', async (input, counts) => {
    expect(await parseQadaDescription(input, '2027-03-20', never)).toEqual({ ok: true, value: { periods: [], quickCounts: counts, ambiguities: [] } });
  });
  it.each([
    'Saya tinggal Subuh 3 kali seminggu selama 2 tahun',
    'Selalu tinggal Subuh',
    'Kadang-kadang tinggal Asar masa kerja',
    'Subuh 3, Subuh 4',
    'I missed 2 years',
  ])('goes to the AI: %s', async (input) => {
    const chat = vi.fn(async () => JSON.stringify(proposalFixture.content));
    await parseQadaDescription(input, '2027-03-20', chat);
    expect(chat).toHaveBeenCalledTimes(1);
  });
});

describe('AI budget', () => {
  it('asks for a repair at most once', async () => {
    const chat = vi.fn(async () => 'not json');
    expect(await parseQadaDescription(text, '2027-03-20', chat)).toEqual({ ok: false, category: 'provider_invalid_output' });
    expect(chat).toHaveBeenCalledTimes(2);
  });
  it('a timeout returns provider_timeout without a second call', async () => {
    const chat = vi.fn((_m: unknown, _f: unknown, signal: AbortSignal) => new Promise<string>((_, reject) =>
      signal.addEventListener('abort', () => reject(Object.assign(new Error('t'), { name: 'TimeoutError' })))));
    expect(await parseQadaDescription(text, '2027-03-20', chat, 20)).toEqual({ ok: false, category: 'provider_timeout' });
    expect(chat).toHaveBeenCalledTimes(1);
  });
});
