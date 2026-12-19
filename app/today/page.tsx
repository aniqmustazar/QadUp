import { Suspense } from 'react';
import { DaybreakEntry } from '@/components/shell/DaybreakEntry';

// `?src=push` (notification tap, sw.js) or `?src=preview` (Reminders screen) shows the arrival notice; `&ctx=prep` the prep variant.
async function Today({ searchParams }: PageProps<'/today'>) {
  const { src, ctx } = await searchParams;
  const arrival = src === 'push' || src === 'preview' ? (ctx === 'prep' ? 'prep' : 'push') : undefined;
  return <DaybreakEntry screen="today" arrival={arrival} />;
}

export default function Page(props: PageProps<'/today'>) {
  return <Suspense fallback={<DaybreakEntry screen="today" />}><Today {...props} /></Suspense>;
}
