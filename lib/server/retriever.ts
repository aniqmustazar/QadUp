// Keyword and alias retrieval in BM and EN over the versioned catalog (ADR-08). Pure.
import { isPublishable, type Catalog, type CatalogFaq, type CatalogSource, type CatalogVideo } from './resolver';

export const MAX_EXCERPTS = 8;

/** Lowercase, strip diacritics and punctuation, pad with spaces so phrases match on word boundaries. */
export function normalize(text: string): string {
  return ` ${text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
}

const hasPhrase = (q: string, phrase: string) => { const p = normalize(phrase); return p.trim() !== '' && q.includes(p); };

// S-18 authority preference: local guidance first, then primary evidence, then explanation.
const AUTHORITY_RANK: Record<CatalogSource['authorityType'], number> = { jakim: 0, mufti: 1, quran: 2, hadith: 3, scholar: 4, institution: 5 };

function scoreSource(q: string, s: CatalogSource): number {
  const phrases = [...s.topics, ...s.aliases].filter((p) => hasPhrase(q, p)).length;
  const titleWords = new Set(normalize(`${s.title.ms} ${s.title.en}`).trim().split(' ').filter((w) => w.length >= 4));
  return phrases * 3 + [...titleWords].filter((w) => q.includes(` ${w} `)).length;
}

/** Up to 8 published, non-withdrawn sources that match the question, best and most authoritative first. */
export function retrieve(question: string, catalog: Catalog): CatalogSource[] {
  const q = normalize(question);
  return catalog.sources
    .filter(isPublishable)
    .map((s) => ({ s, score: scoreSource(q, s) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || AUTHORITY_RANK[a.s.authorityType] - AUTHORITY_RANK[b.s.authorityType])
    .slice(0, MAX_EXCERPTS)
    .map((x) => x.s);
}

/** Topics of the question: those of the retrieved sources plus any topic named directly. */
export function questionTopics(question: string, hits: CatalogSource[], catalog: Catalog): Set<string> {
  const q = normalize(question);
  const named = [...catalog.faqs, ...catalog.routes].flatMap((x) => x.topics).filter((t) => hasPhrase(q, t));
  return new Set([...hits.flatMap((s) => s.topics), ...named]);
}

/** Clips ILMU may choose from: published, not withdrawn, sharing a topic with the retrieved sources (TAN-05). */
export function candidateVideos(topics: ReadonlySet<string>, catalog: Catalog): CatalogVideo[] {
  return catalog.videos.filter((v) => !v.withdrawn && isPublishable(v) && v.topics.some((t) => topics.has(t))).slice(0, 6);
}

/** Best published FAQ on one of these topics, or null. Used only on the fallback path (TAN-03). */
export function findFaq(topics: ReadonlySet<string>, catalog: Catalog): CatalogFaq | null {
  return catalog.faqs
    .filter(isPublishable)
    .map((f) => ({ f, n: f.topics.filter((t) => topics.has(t)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)[0]?.f ?? null;
}
