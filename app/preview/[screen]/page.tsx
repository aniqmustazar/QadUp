import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import type { Screen } from '@/components/ui/Daybreak';
import { Preview } from './Preview';

const previewScreens = ['today', 'qada', 'qada-guide', 'qada-history', 'reminders', 'tanya', 'sunnah', 'settings'] satisfies Screen[];

type PreviewPageProps = {
  params: Promise<{ screen: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function Scenario({ params, searchParams }: PreviewPageProps) {
  const { screen } = await params;
  const query = await searchParams;
  const first = (key: string) => {
    const value = query[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const scenario = first('scenario') || 'default';
  const lang = first('lang');
  const latency = first('latency');
  const fail = first('fail');
  const selected = previewScreens.find((item) => item === screen);
  if (!selected) notFound();
  return <Preview key={JSON.stringify([screen, scenario, lang, latency, fail])} start={selected} scenario={scenario}
    lang={lang === 'ms' || lang === 'en' ? lang : undefined}
    latency={Math.max(0, Math.min(3000, Number(latency) || 0))} failure={fail} />;
}

export default function Page(props: PreviewPageProps) {
  if (process.env.NODE_ENV !== 'development' || process.env.NEXT_PUBLIC_APP_ENV === 'production') notFound();
  return <Suspense fallback={null}><Scenario {...props} /></Suspense>;
}
