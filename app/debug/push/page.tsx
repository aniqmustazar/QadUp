'use client';
// Dev-only push check (REM-03/REM-04) until Ainin's screens land: drives the live ports, adds no logic.
// 404 in production. Delete once the Reminders screen can do the same.
import { notFound } from 'next/navigation';
import { useState } from 'react';
import { localTime } from '@/lib/clock';
import { useQada, useReminders } from '@/lib/ports/context';

export default function Page() {
  if (process.env.NEXT_PUBLIC_APP_ENV === 'production') notFound();
  const qada = useQada();
  const reminders = useReminders();
  const [out, setOut] = useState('');
  const show = (label: string, value: unknown) => setOut(`${label}\n${JSON.stringify(value, null, 2)}`);

  // Plan revision for confirm/updateSchedule; null when no plan exists yet.
  const revision = async () => {
    const t = await qada.loadToday();
    return t.ok && t.value.kind !== 'setup' && t.value.plan.planId ? t.value.plan.revision : null;
  };

  const actions: [string, () => Promise<unknown>][] = [
    ['1. Create test plan (Subuh × 2)', async () => qada.confirmQadaPlan({
      draftId: crypto.randomUUID(), baseRevision: await revision(), entries: [{ kind: 'count', prayer: 'subuh', value: 2 }],
    })],
    ['2. Add fixed slot 2 min from now', async () => {
      const rev = await revision();
      if (rev === null) return 'Create the test plan first';
      const fixedTime = localTime(new Date(Date.now() + 120_000));
      return qada.updateSchedule([{ slotId: 'debug', kind: 'fixed', fixedTime, weekdays: [1, 2, 3, 4, 5, 6, 7], prayersPerSlot: 1, active: true }], rev);
    }],
    // Must stay the first await after the tap: Safari only allows the permission prompt straight from the gesture.
    ['3. Enable push', () => reminders.enablePush()],
    ['Log one Subuh (2nd log = target reached → reminders off)', () =>
      qada.logCompletion({ completionId: crypto.randomUUID(), prayer: 'subuh', source: 'logPrayer' })],
    ['Show reminder state', () => reminders.getReminderState()],
    ['Disable push', () => reminders.disablePush()],
  ];

  return (
    <main className="p-4 flex flex-col gap-3 max-w-md">
      <h1 className="text-xl font-semibold">Push debug</h1>
      {actions.map(([label, run]) => (
        <button key={label} type="button" className="border rounded p-3 text-left"
          onClick={() => { void run().then((v) => show(label, v), (e: unknown) => show(`${label} threw`, String(e))); }}>
          {label}
        </button>
      ))}
      <pre aria-live="polite" className="text-xs whitespace-pre-wrap break-all">{out}</pre>
    </main>
  );
}
