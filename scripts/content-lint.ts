// Content lint (QUAL-03, QAD-07, SUN-01, G-10). Run: node scripts/content-lint.ts
// The Zod schemas below are the catalog schema (03 §3.5). BM/EN parity is enforced by `I18n`.
// With NEXT_PUBLIC_APP_ENV=production it also fails on any `pending` item, so a production build cannot ship unreviewed content.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';

const I18n = z.strictObject({ ms: z.string().trim().min(1), en: z.string().trim().min(1) });
const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const Url = z.url({ protocol: /^https$/ });
const Verification = {
  status: z.enum(['verified', 'pending', 'withdrawn']),
  verifiedAt: z.iso.date().nullable(),
  verifiedBy: z.string().min(1).nullable(),
};

const Source = z.strictObject({
  sourceId: Id, publisher: z.string().min(1),
  authorityType: z.enum(['mufti', 'jakim', 'quran', 'hadith', 'scholar', 'institution']),
  jurisdiction: z.string().min(1).nullable(), applicability: z.string().min(1).nullable(),
  title: I18n, url: Url, language: z.enum(['ms', 'en', 'ar']), publishedAt: z.iso.date().nullable(),
  excerptPermission: z.enum(['quote', 'summaryOnly']), // summaryOnly = original team-written summary (S-18)
  excerpt: I18n.nullable(), summary: I18n.nullable(),
  topics: z.array(z.string().min(1)), aliases: z.array(z.string().min(1)),
  ...Verification,
});

const PRAYERS = ['subuh', 'zohor', 'asar', 'maghrib', 'isyak'] as const;
export const RAKAAT = { subuh: 2, zohor: 4, asar: 4, maghrib: 3, isyak: 4 } as const;

const Guide = z.strictObject({
  guideId: z.string(), prayer: z.enum(PRAYERS), name: I18n, rakaat: z.number().int(),
  preparation: z.array(I18n).min(1),
  steps: z.array(z.strictObject({
    stepId: Id, title: I18n, arabic: z.string().min(1).nullable(), rumi: z.string().min(1).nullable(), meaning: I18n.nullable(),
  })).min(1),
  sourceIds: z.array(Id).min(1),
  audio: z.strictObject({ url: Url, reciter: z.string().min(1), rightsStatus: z.enum(['verified', 'pending', 'denied']) }).nullable(),
  ...Verification,
});

const SunnahCard = z.strictObject({
  cardId: Id, action: I18n, minutes: z.union([z.number().int().positive(), z.literal('variable')]),
  cost: z.enum(['free', 'variable']), interests: z.array(Id).min(1),
  timing: z.string().min(1).optional(), prerequisites: z.string().min(1).optional(),
  sourceIds: z.array(Id).min(1), ...Verification,
});

const Faq = z.strictObject({ faqId: Id, question: I18n, answer: I18n, sourceIds: z.array(Id).min(1), topics: z.array(z.string().min(1)), ...Verification });
const Route = z.strictObject({ routeId: Id, name: z.string().min(1), url: Url, jurisdiction: z.string().min(1), topics: z.array(z.string().min(1)), ...Verification });
const Speaker = z.strictObject({
  speakerId: Id, name: z.string().min(1), roles: z.array(z.string().min(1)), credentials: z.array(z.string().min(1)),
  bio: I18n.nullable(), profileSourceIds: z.array(Id), ...Verification,
});
const Video = z.strictObject({
  videoId: Id, platform: z.enum(['youtube', 'tiktok', 'x']), platformId: z.string().min(1), title: z.string().min(1),
  publisher: z.string().min(1).nullable(), speakerId: Id, language: z.enum(['ms', 'en', 'mixed']),
  durationSec: z.number().int().positive().nullable(), segmentStartSec: z.number().int().nonnegative().nullable(),
  topics: z.array(z.string().min(1)), summary: I18n.nullable(),
  rightsStatus: z.enum(['verified', 'pending', 'denied']), ...Verification,
});

const Manifest = z.strictObject({
  catalogVersion: z.string().regex(/^v\d+$/),
  timetableVersion: z.strictObject({ WLY01: z.string().regex(/^\d{4}\.v\d+$/).nullable() }), // null until G-01 import
});

const HHmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Timetable = z.strictObject({
  zone: z.literal('WLY01'), version: z.string(),
  source: z.strictObject({ publisher: z.literal('JAKIM e-Solat'), url: Url, importedAt: z.iso.datetime(), verifiedAt: z.iso.datetime().nullable(), verifiedBy: z.string().min(1).nullable() }),
  coveredFrom: z.iso.date(), coveredTo: z.iso.date(),
  days: z.record(z.iso.date(), z.strictObject({ imsak: HHmm, subuh: HHmm, syuruk: HHmm, zohor: HHmm, asar: HHmm, maghrib: HHmm, isyak: HHmm })),
});

export const CATALOG_FILES = ['sources', 'sunnah-cards', 'faqs', 'routes', 'speakers', 'videos'] as const;
type CatalogFile = typeof CATALOG_FILES[number];

/** Raw parsed JSON; `undefined` means the file does not exist. */
export interface ContentSet {
  manifest: unknown;
  catalog: Record<CatalogFile, unknown>;
  guides: Record<typeof PRAYERS[number], unknown>;
  timetables: Record<string, unknown>; // key: version, e.g. 2027.v1
}

const readJson = (path: string): unknown => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined);

export function loadContent(root: string): ContentSet {
  const manifest = readJson(join(root, 'manifest.json'));
  const m = Manifest.safeParse(manifest);
  const catalogDir = join(root, 'catalog', m.success ? m.data.catalogVersion : 'missing');
  const wly01 = m.success ? m.data.timetableVersion.WLY01 : null;
  return {
    manifest,
    catalog: Object.fromEntries(CATALOG_FILES.map((f) => [f, readJson(join(catalogDir, `${f}.json`))])) as ContentSet['catalog'],
    guides: Object.fromEntries(PRAYERS.map((p) => [p, readJson(join(root, 'guides', `guide-${p}.json`))])) as ContentSet['guides'],
    timetables: wly01 ? { [wly01]: readJson(join(root, 'timetables', 'WLY01', `${wly01}.json`)) } : {},
  };
}

export function lintContent(c: ContentSet, { production }: { production: boolean }): string[] {
  const errors: string[] = [];
  const parse = <S extends z.ZodType>(schema: S, value: unknown, where: string): z.output<S> | undefined => {
    if (value === undefined) { errors.push(`${where}: file missing`); return undefined; }
    const r = schema.safeParse(value);
    if (r.success) return r.data;
    for (const i of r.error.issues) errors.push(`${where}${i.path.length ? `[${i.path.join('.')}]` : ''}: ${i.message}`);
    return undefined;
  };

  const manifest = parse(Manifest, c.manifest, 'manifest.json');
  const sources = parse(z.array(Source), c.catalog.sources, 'sources.json') ?? [];
  const cards = parse(z.array(SunnahCard), c.catalog['sunnah-cards'], 'sunnah-cards.json') ?? [];
  const faqs = parse(z.array(Faq), c.catalog.faqs, 'faqs.json') ?? [];
  const routes = parse(z.array(Route), c.catalog.routes, 'routes.json') ?? [];
  const speakers = parse(z.array(Speaker), c.catalog.speakers, 'speakers.json') ?? [];
  const videos = parse(z.array(Video), c.catalog.videos, 'videos.json') ?? [];
  const guides = PRAYERS.flatMap((p) => {
    const g = parse(Guide, c.guides[p], `guide-${p}.json`);
    return g ? [g] : [];
  });

  type Item = { where: string; status: string; verifiedAt: string | null; verifiedBy: string | null; refs: string[] };
  const items: Item[] = [
    ...sources.map((s) => ({ where: `source ${s.sourceId}`, ...s, refs: [] })),
    ...guides.map((g) => ({ where: g.guideId, ...g, refs: g.sourceIds })),
    ...cards.map((x) => ({ where: `card ${x.cardId}`, ...x, refs: x.sourceIds })),
    ...faqs.map((x) => ({ where: `faq ${x.faqId}`, ...x, refs: x.sourceIds })),
    ...routes.map((x) => ({ where: `route ${x.routeId}`, ...x, refs: [] })),
    ...speakers.map((x) => ({ where: `speaker ${x.speakerId}`, ...x, refs: x.profileSourceIds })),
    ...videos.map((x) => ({ where: `video ${x.videoId}`, ...x, refs: [] })),
  ];

  const seen = new Set<string>();
  for (const it of items) if (seen.has(it.where)) errors.push(`${it.where}: duplicate id`); else seen.add(it.where);

  const sourceById = new Map(sources.map((s) => [s.sourceId, s]));
  for (const it of items) {
    if (it.status === 'verified' && (!it.verifiedAt || !it.verifiedBy)) errors.push(`${it.where}: verified without verifiedAt and verifiedBy`);
    if (production && it.status === 'pending') errors.push(`${it.where}: status pending, not allowed in a production build`);
    for (const ref of it.refs) {
      const s = sourceById.get(ref);
      if (!s) errors.push(`${it.where}: unknown sourceId ${ref}`);
      else if (production && it.status === 'verified' && s.status !== 'verified') errors.push(`${it.where}: cites ${ref} which is ${s.status}`);
    }
  }

  for (const s of sources) {
    if (s.excerptPermission === 'summaryOnly' && s.excerpt) errors.push(`source ${s.sourceId}: excerpt present without quote permission`);
    if (s.status === 'verified' && !(s.excerptPermission === 'quote' ? s.excerpt : s.summary)) errors.push(`source ${s.sourceId}: verified without ${s.excerptPermission === 'quote' ? 'excerpt' : 'summary'}`);
  }

  for (const g of guides) {
    if (g.guideId !== `guide-${g.prayer}`) errors.push(`${g.guideId}: guideId must be guide-${g.prayer}`);
    if (g.rakaat !== RAKAAT[g.prayer]) errors.push(`${g.guideId}: rakaat ${g.rakaat}, expected ${RAKAAT[g.prayer]}`);
    g.steps.forEach((st) => { if (st.arabic && !st.meaning) errors.push(`${g.guideId} step ${st.stepId}: Arabic without BM/EN meaning`); });
    if (g.audio && g.audio.rightsStatus !== 'verified' && production) errors.push(`${g.guideId}: audio rights ${g.audio.rightsStatus} (G-09)`);
  }

  const speakerIds = new Set(speakers.map((s) => s.speakerId));
  for (const v of videos) {
    if (!speakerIds.has(v.speakerId)) errors.push(`video ${v.videoId}: unknown speakerId ${v.speakerId}`);
    if (v.status === 'verified' && v.rightsStatus !== 'verified') errors.push(`video ${v.videoId}: verified without verified rights (PT-03)`);
  }

  const wly01 = manifest?.timetableVersion.WLY01;
  if (wly01) {
    const t = parse(Timetable, c.timetables[wly01], `timetables/WLY01/${wly01}.json`);
    if (t && t.version !== wly01) errors.push(`timetable ${wly01}: version field is ${t.version}`);
    if (t && production && !t.source.verifiedAt) errors.push(`timetable ${wly01}: not verified against e-Solat (G-01)`);
  }

  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const production = process.env.NEXT_PUBLIC_APP_ENV === 'production';
  const errors = lintContent(loadContent(fileURLToPath(new URL('../content/', import.meta.url))), { production });
  for (const e of errors) console.error(`content-lint: ${e}`);
  console.log(`content-lint (${production ? 'production' : 'non-production'}): ${errors.length} error(s)`);
  process.exit(errors.length ? 1 : 0);
}
