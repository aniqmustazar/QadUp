// Catalog types (03 §3.5) and resolution of IDs to display data. Titles, URLs and speakers come only
// from the catalog, never from the model (TAN-03, TAN-04, TAN-05).
import type { Lang } from '@/lib/contracts/common';
import type { Citation, ClipRef, ConsultationRouteRef, SourceRef } from '@/lib/contracts/tanya';

type Localized = Record<Lang, string>;
type ContentStatus = 'verified' | 'pending' | 'withdrawn';

export interface CatalogSource {
  sourceId: string; publisher: string;
  authorityType: 'mufti' | 'jakim' | 'quran' | 'hadith' | 'scholar' | 'institution';
  jurisdiction?: string | null; title: Localized; url: string; language: string; publishedAt?: string | null;
  excerpt?: Localized | null; summary?: Localized | null; excerptPermission: 'quote' | 'summaryOnly';
  topics: string[]; aliases: string[]; status: ContentStatus;
}
export interface CatalogFaq { faqId: string; question: Localized; answer: Localized; sourceIds: string[]; topics: string[]; status: ContentStatus }
export interface CatalogRoute { routeId: string; name: string; url: string; jurisdiction?: string | null; topics: string[]; status: ContentStatus }
export interface CatalogVideo {
  videoId: string; platform: ClipRef['platform']; platformId: string; title: string; publisher: string | null;
  speakerId: string; language: string; durationSec: number | null; segmentStartSec?: number | null; topics: string[];
  status: ContentStatus;                                    // withdrawn is a status (T6), so isPublishable drops it
}
export interface CatalogSpeaker { speakerId: string; name: string; status: ContentStatus }
export interface Catalog {
  version: string;
  sources: CatalogSource[]; faqs: CatalogFaq[]; routes: CatalogRoute[]; videos: CatalogVideo[]; speakers: CatalogSpeaker[];
}

/** QUAL-03: production uses only `verified` items. Pending samples stay usable in dev and tests. */
export function isPublishable(item: { status: ContentStatus }): boolean {
  return item.status === 'verified' || (item.status === 'pending' && process.env.NEXT_PUBLIC_APP_ENV !== 'production');
}

export function toSourceRef(s: CatalogSource, lang: Lang): SourceRef {
  const withdrawn = s.status === 'withdrawn';
  // S-18: without recorded permission, show the team's summary instead of a quote. Withdrawn shows neither (TAN-04).
  const text = s.excerptPermission === 'quote' ? s.excerpt : s.summary;
  return {
    sourceId: s.sourceId, title: s.title[lang] || s.title.ms, publisher: s.publisher,
    excerpt: withdrawn ? '' : (text?.[lang] || text?.ms || ''),
    url: s.url, language: s.language, ...(s.publishedAt ? { publishedAt: s.publishedAt } : {}), withdrawn,
  };
}

/** `claims` are already validated against the allowed set, so every ID resolves. */
export function resolveCitations(claims: { marker: number; sourceIds: string[] }[], catalog: Catalog, lang: Lang): Citation[] {
  const byId = new Map(catalog.sources.map((s) => [s.sourceId, s]));
  return claims.map((c) => ({ marker: c.marker, sources: c.sourceIds.flatMap((id) => { const s = byId.get(id); return s ? [toSourceRef(s, lang)] : []; }) }));
}

/** Drops unknown, unpublishable or withdrawn clips and clips without a known speaker; max 3 (TAN-05). */
export function resolveVideos(videoIds: string[], catalog: Catalog): ClipRef[] {
  const speakers = new Map(catalog.speakers.filter(isPublishable).map((s) => [s.speakerId, s]));
  return videoIds.flatMap((id) => {
    const v = catalog.videos.find((x) => x.videoId === id);
    const speaker = v && speakers.get(v.speakerId);
    // ClipRef needs a duration; a catalog entry still missing one (null) cannot be shown yet.
    if (!v || !speaker || !isPublishable(v) || v.durationSec == null) return [];
    return [{
      videoId: v.videoId, platform: v.platform, title: v.title, speaker: { speakerId: speaker.speakerId, name: speaker.name },
      language: v.language, durationSec: v.durationSec, ...(v.segmentStartSec != null ? { startSec: v.segmentStartSec } : {}),
    }];
  }).slice(0, 3);
}

/** Consultation routes for a limitation: topic matches first, else any published route; max 3. */
export function routesFor(topics: ReadonlySet<string>, catalog: Catalog): ConsultationRouteRef[] {
  const published = catalog.routes.filter(isPublishable);
  const matching = published.filter((r) => r.topics.some((t) => topics.has(t)));
  return (matching.length ? matching : published).slice(0, 3).map(({ routeId, name, url }) => ({ routeId, name, url }));
}
