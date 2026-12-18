import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lintContent, loadContent, type ContentSet } from '../../../scripts/content-lint';

const repo = loadContent(fileURLToPath(new URL('../../../content/', import.meta.url)));
const fresh = (): ContentSet => structuredClone(repo);
// Mutable views over the raw JSON for fixture edits.
type Row = Record<string, unknown>;
const rows = (c: ContentSet, f: keyof ContentSet['catalog']) => c.catalog[f] as Row[];
const verify = (r: Row) => Object.assign(r, { status: 'verified', verifiedAt: '2027-01-01', verifiedBy: 'reviewer-a' });

describe('content-lint on the committed content', () => {
  it('passes outside production (everything is pending, which is allowed)', () => {
    expect(lintContent(repo, { production: false })).toEqual([]);
  });

  it('fails a production build because items are still pending', () => {
    const errors = lintContent(repo, { production: true });
    expect(errors.some((e) => e.includes('guide-subuh: status pending'))).toBe(true);
    expect(errors.some((e) => e.includes('card card-charity: status pending'))).toBe(true);
  });

  it('has all five guides with rakaat 2/4/4/3/4 and audio null', () => {
    const g = repo.guides as Record<string, { rakaat: number; audio: unknown }>;
    expect([g.subuh.rakaat, g.zohor.rakaat, g.asar.rakaat, g.maghrib.rakaat, g.isyak.rakaat]).toEqual([2, 4, 4, 3, 4]);
    expect(Object.values(g).every((x) => x.audio === null)).toBe(true);
  });
});

describe('content-lint rejects', () => {
  it('a missing guide file', () => {
    const c = fresh(); c.guides.asar = undefined;
    expect(lintContent(c, { production: false })).toContain('guide-asar.json: file missing');
  });

  it('a wrong rakaat count', () => {
    const c = fresh(); (c.guides.maghrib as Row).rakaat = 4;
    expect(lintContent(c, { production: false })).toContain('guide-maghrib: rakaat 4, expected 3');
  });

  it('BM text without EN (parity)', () => {
    const c = fresh(); rows(c, 'sunnah-cards')[0].action = { ms: 'Baca al-Quran' };
    expect(lintContent(c, { production: false }).some((e) => e.startsWith('sunnah-cards.json[0.action.en]'))).toBe(true);
  });

  it('a source without excerptPermission', () => {
    const c = fresh(); delete rows(c, 'sources')[0].excerptPermission;
    expect(lintContent(c, { production: false }).some((e) => e.startsWith('sources.json[0.excerptPermission]'))).toBe(true);
  });

  it('an excerpt on a summaryOnly source', () => {
    const c = fresh(); rows(c, 'sources')[0].excerpt = { ms: 'petikan', en: 'quote' };
    expect(lintContent(c, { production: false })).toContain('source src-muftiwp-niat: excerpt present without quote permission');
  });

  it('a verified item without verifiedAt', () => {
    const c = fresh(); Object.assign(rows(c, 'routes')[0], { status: 'verified', verifiedBy: 'reviewer-a' });
    expect(lintContent(c, { production: false })).toContain('route route-muftiwp: verified without verifiedAt and verifiedBy');
  });

  it('an unknown sourceId', () => {
    const c = fresh(); rows(c, 'sunnah-cards')[0].sourceIds = ['src-does-not-exist'];
    expect(lintContent(c, { production: false })).toContain('card card-quran-short: unknown sourceId src-does-not-exist');
  });

  it('a verified video without verified rights', () => {
    const c = fresh(); verify(rows(c, 'videos')[0]);
    expect(lintContent(c, { production: false })).toContain('video vid-azhar-qada-bertahun: verified without verified rights (PT-03)');
  });

  it('in production, a verified card citing a pending source', () => {
    const c = fresh(); verify(rows(c, 'sunnah-cards')[0]);
    expect(lintContent(c, { production: true })).toContain('card card-quran-short: cites src-hadith-muslim-804a which is pending');
  });

  it('in production, guide audio whose rights are not verified (G-09)', () => {
    const c = fresh(); (c.guides.subuh as Row).audio = { url: 'https://example.org/a.mp3', reciter: 'Fictional reciter', rightsStatus: 'pending' };
    expect(lintContent(c, { production: true })).toContain('guide-subuh: audio rights pending (G-09)');
  });

  it('a manifest timetable version with no file (G-01)', () => {
    const c = fresh(); (c.manifest as { timetableVersion: { WLY01: string } }).timetableVersion.WLY01 = '2027.v1';
    expect(lintContent(c, { production: false })).toContain('timetables/WLY01/2027.v1.json: file missing');
  });
});
