import { describe, expect, it } from 'vitest';
import proposalFixture from '../../fixtures/ilmu/qada_parse.json';
import { IlmuError } from '@/lib/server/ilmu';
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
    expect(await parseQadaDescription(text, '2027-03-20', async () => { throw new IlmuError('provider_unavailable'); })).toEqual({ ok: false, category: 'provider_unavailable' });
  });
});
