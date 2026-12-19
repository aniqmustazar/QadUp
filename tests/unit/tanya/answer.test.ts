import { describe, expect, it, vi } from 'vitest';
import catalogJson from '../../fixtures/ilmu/catalog.json';
import type { TanyaAnswerRequest } from '@/lib/contracts/tanya';
import { IlmuError, type ChatFn } from '@/lib/server/ilmu';
import type { Catalog } from '@/lib/server/resolver';
import { retrieve } from '@/lib/server/retriever';
import { answerTanya } from '@/lib/server/tanyaAnswer';

const catalog = catalogJson as Catalog;
const req = (question: string): TanyaAnswerRequest => ({
  requestId: '0b9e5c3a-61c2-4f50-8d36-000000000042', question, context: [], answerLanguage: 'en', appLanguage: 'ms', catalogVersion: 'test.1',
});
const reply = (over: Record<string, unknown>) => JSON.stringify({ status: 'answered', answer: '', claimSourceIds: [], reason: '', videoIds: [], ...over });
const good = reply({ answer: 'Nisab applies [1].', claimSourceIds: [{ marker: 1, sourceIds: ['src-test-zakat-01'] }], videoIds: ['vid-test-01'] });

describe('answerTanya', () => {
  it('resolves citations, publisher and clips from the catalog, never from the model', async () => {
    const out = await answerTanya(req('Berapa nisab zakat simpanan?'), catalog, async () => good);
    expect(out).toMatchObject({ ok: true, value: { status: 'answered', label: 'AI-assisted', messageId: '0b9e5c3a-61c2-4f50-8d36-000000000042:a', reportIssue: true } });
    if (!out.ok || out.value.status !== 'answered') throw new Error('expected answered');
    expect(out.value.citations[0].sources[0]).toMatchObject({ sourceId: 'src-test-zakat-01', publisher: 'Fictional Mufti Office', url: 'https://example.org/zakat', excerpt: 'Fictional summary about nisab.' });
    expect(out.value.videos).toEqual([expect.objectContaining({ videoId: 'vid-test-01', speaker: { speakerId: 'spk-test-01', name: 'Sample Speaker' } })]);
  });

  it('repairs once: an unknown source ID on the first try, valid on the second, gives an answer', async () => {
    const chat = vi.fn<ChatFn>()
      .mockResolvedValueOnce(reply({ answer: 'X [1].', claimSourceIds: [{ marker: 1, sourceIds: ['src-invented'] }] }))
      .mockResolvedValueOnce(good);
    const out = await answerTanya(req('nisab zakat'), catalog, chat);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ ok: true, value: { status: 'answered' } });
  });

  it('unknown source ID twice → invalid_output limitation, the invented ID is never shown', async () => {
    const bad = reply({ answer: 'X [1].', claimSourceIds: [{ marker: 1, sourceIds: ['src-invented'] }] });
    const out = await answerTanya(req('nisab zakat'), catalog, async () => bad);
    expect(out).toMatchObject({ ok: true, value: { status: 'limitation', reason: 'invalid_output' } });
    expect(JSON.stringify(out)).not.toContain('src-invented');
  });

  it('missing marker twice → fallback, not an answer', async () => {
    const out = await answerTanya(req('nisab zakat'), catalog, async () => reply({ answer: 'No markers here.', claimSourceIds: [{ marker: 1, sourceIds: ['src-test-zakat-01'] }] }));
    expect(out.ok && out.value.status).not.toBe('answered');
  });

  it('URL in text twice → fallback, not an answer', async () => {
    const out = await answerTanya(req('nisab zakat'), catalog, async () => reply({ answer: 'See www.example.com [1].', claimSourceIds: [{ marker: 1, sourceIds: ['src-test-zakat-01'] }] }));
    expect(out.ok && out.value.status).not.toBe('answered');
  });

  it('timeout → provider_unavailable limitation with consultation routes', async () => {
    const out = await answerTanya(req('nisab zakat'), catalog, async () => { throw new IlmuError('provider_timeout'); });
    expect(out).toMatchObject({ ok: true, value: { status: 'limitation', reason: 'provider_unavailable', routes: [{ routeId: 'route-test-mufti-wp' }] } });
  });

  it('a real 20 s budget overrun becomes a limitation (short budget in the test)', async () => {
    const hang: ChatFn = (_m, _f, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    const out = await answerTanya(req('nisab zakat'), catalog, hang, 20);
    expect(out).toMatchObject({ ok: true, value: { status: 'limitation', reason: 'provider_unavailable' } });
  });

  it('timeout on a topic with a verified FAQ → faq status with its sources', async () => {
    const out = await answerTanya(req('How does fidyah work for fasting?'), catalog, async () => { throw new IlmuError('provider_unavailable'); });
    expect(out).toMatchObject({ ok: true, value: { status: 'faq', faq: { faqId: 'faq-test-fasting-01', citations: [{ marker: 1 }] } } });
  });

  it('personal ruling → personal_ruling limitation naming a route, never an FAQ', async () => {
    const out = await answerTanya(req('My own zakat case: nisab for my late father?'), catalog, async () => reply({ status: 'personal_ruling' }));
    expect(out).toMatchObject({ ok: true, value: { status: 'limitation', reason: 'personal_ruling', routes: [{ routeId: 'route-test-mufti-wp' }] } });
  });

  it('no retrieval match → one general AI answer, labelled, with routes (no source-backed call)', async () => {
    const chat = vi.fn<ChatFn>(async (_m, format) => { expect(format.name).toBe('tanya_general'); return '{"answer":"Jawapan umum."}'; });
    const out = await answerTanya(req('Completely unrelated words'), catalog, chat);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ ok: true, value: { status: 'general', label: 'AI-general', text: 'Jawapan umum.' } });
  });

  it('model says insufficient_evidence → general answer; if that fails too → the old limitation', async () => {
    const insufficient = JSON.stringify({ status: 'insufficient_evidence', answer: '', claimSourceIds: [], reason: '', videoIds: [] });
    const ok = await answerTanya(req('nisab zakat'), catalog, vi.fn<ChatFn>().mockResolvedValueOnce(insufficient).mockResolvedValueOnce('{"answer":"Umum."}'));
    expect(ok).toMatchObject({ ok: true, value: { status: 'general', text: 'Umum.' } });
    const down = await answerTanya(req('Completely unrelated words'), catalog, async () => { throw new IlmuError('provider_unavailable'); });
    expect(down).toMatchObject({ ok: true, value: { status: 'limitation', reason: 'insufficient_evidence' } });
  });

  it('ILMU rate limit → rate_limited error for the route', async () => {
    const out = await answerTanya(req('nisab zakat'), catalog, async () => { throw new IlmuError('rate_limited'); });
    expect(out).toEqual({ ok: false, category: 'rate_limited' });
  });
});

describe('retrieve', () => {
  it('matches BM and EN aliases and excludes withdrawn sources', () => {
    expect(retrieve('berapa NISAB?', catalog).map((s) => s.sourceId)).toEqual(['src-test-zakat-01']);
    expect(retrieve('savings zakat', catalog).map((s) => s.sourceId)).toEqual(['src-test-zakat-01']);
  });
});
