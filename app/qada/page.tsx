import { Suspense } from 'react';
import { DaybreakEntry } from '@/components/shell/DaybreakEntry';

// `?view=routine` opens the schedule editor (Reminders → "Edit routine"), `?view=methods` the estimate form.
async function Qada({ searchParams }: PageProps<'/qada'>) {
  const { view } = await searchParams;
  return <DaybreakEntry screen="qada" start={view === 'routine' || view === 'methods' ? view : 'overview'} />;
}

export default function Page(props: PageProps<'/qada'>) {
  return <Suspense fallback={<DaybreakEntry screen="qada" />}><Qada {...props} /></Suspense>;
}
