// Placeholder (T0). Wiring: render Ainin's GuideScreen from components/** here once merged.
import { notFound } from 'next/navigation';
import { PRAYERS, type PrayerType } from '@/lib/contracts/qada';

// Five fixed guides; Cache Components needs the params known at build time.
export function generateStaticParams() {
  return PRAYERS.map((prayer) => ({ prayer }));
}

export default async function Page({ params }: PageProps<'/qada/guide/[prayer]'>) {
  const { prayer } = await params;
  if (!PRAYERS.includes(prayer as PrayerType)) notFound();
  return <main><h1>Guide: {prayer}</h1></main>;
}
