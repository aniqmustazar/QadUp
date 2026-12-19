import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { PRAYERS, type PrayerType } from '@/lib/contracts/qada';
import type { GuideContent } from '@/components/qada/QadaDetails';
import { DaybreakEntry } from '@/components/shell/DaybreakEntry';
import sources from '@/content/catalog/v1/sources.json';
import asar from '@/content/guides/guide-asar.json';
import isyak from '@/content/guides/guide-isyak.json';
import maghrib from '@/content/guides/guide-maghrib.json';
import subuh from '@/content/guides/guide-subuh.json';
import zohor from '@/content/guides/guide-zohor.json';

const guides = { subuh, zohor, asar, maghrib, isyak };

// Five fixed guides; Cache Components needs the params known at build time.
export function generateStaticParams() {
  return PRAYERS.map((prayer) => ({ prayer }));
}

/** T6 guide JSON → Ainin's GuideContent. Withdrawn guides and sources are hidden; pending ones show (as Sunnah). */
function guideContent(prayer: PrayerType): GuideContent | undefined {
  const g = guides[prayer];
  if (g.status === 'withdrawn') return undefined;
  return {
    steps: g.steps.map((s) => ({ text: s.title, ...(s.arabic ? { ar: s.arabic } : {}), ...(s.rumi ? { rumi: s.rumi } : {}) })),
    sources: g.sourceIds.flatMap((id) => {
      const src = sources.find((x) => x.sourceId === id && x.status !== 'withdrawn');
      return src ? [{ title: src.title.ms === src.title.en ? src.title.en : `${src.title.ms} · ${src.title.en}`, url: src.url, publisher: src.publisher }] : [];
    }),
  };
}

async function Guide({ params }: PageProps<'/qada/guide/[prayer]'>) {
  const { prayer } = await params;
  if (!PRAYERS.includes(prayer as PrayerType)) notFound();
  return <DaybreakEntry screen="qada-guide" prayer={prayer as PrayerType} content={guideContent(prayer as PrayerType)} />;
}

export default function Page(props: PageProps<'/qada/guide/[prayer]'>) {
  return <Suspense fallback={null}><Guide {...props} /></Suspense>;
}
