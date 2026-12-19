'use client';

import { useState } from 'react';
import type { AppError, Result } from '@/lib/contracts/common';
import type { ReminderState } from '@/lib/contracts/schedule';
import { useReminders } from '@/lib/ports/context';
import { Panel, PortError, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

export function ReminderScreen({ previewArrival, editRoutine, iosHint, pauseUntil }: {
  previewArrival: (kind: 'push' | 'prep') => void;
  editRoutine: () => void;
  iosHint: boolean;
  pauseUntil: () => string;
}) {
  const { t } = useDaybreak();
  const reminders = useReminders();
  const { result, retry } = usePortResult(reminders.getReminderState);
  const [updated, setUpdated] = useState<ReminderState>();
  const state = updated ?? (result?.ok ? result.value : undefined);
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  const [snooze, setSnooze] = useState('');
  async function action(run: () => Promise<Result<ReminderState>>) {
    setBusy(true);
    setError(undefined);
    const next = await run();
    if (next.ok) setUpdated(next.value);
    else setError(next.error);
    setBusy(false);
  }
  async function snoozeBy(slotId: string, minutes: 10 | 15 | 30) {
    setBusy(true);
    setError(undefined);
    const next = await reminders.snooze(slotId, minutes);
    if (next.ok) setSnooze(new Intl.DateTimeFormat('en-MY', { timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(next.value.dueAt)));
    else setError(next.error);
    setBusy(false);
  }
  return <>
    <div className="db-row"><h1>{t('reminders')}</h1><button onClick={editRoutine}>{t('editRoutine')}</button></div>
    {!result && <p role="status">{t('loading')}</p>}
    {result && !result.ok && <PortError error={result.error} retry={retry} />}
    {error && <PortError error={error} />}
    {state && <div className="db-grid">
      <div className="db-stack"><Panel><h2>{t('coverage')}</h2><p>{t('coverageWhere')}</p>
        <span className="db-tag">{t(state.timetable.status)}</span>
        {state.timetable.status === 'covered' ? <p>{t('coveredTo')} {state.timetable.coveredTo}</p> :
          <div className="db-actions"><button className="db-primary" disabled={busy} onClick={() => action(() => reminders.confirmCoverage('WLY01'))}>{t('confirmCoverage')}</button>
            <button onClick={editRoutine}>{t('fixedTime')}</button></div>}
        {state.suspendedSlots.length > 0 && <div className="db-notice">{t('suspended')}</div>}
      </Panel>
      <Panel><h2>{t('nextReminder')}</h2>
        {state.next && !state.next.suspended ? <>
          <p>{t(state.next.kind)} · {state.next.localDate} · {state.next.localTime}</p>
          <div className="db-actions"><button onClick={() => previewArrival(state.next?.kind === 'prep' ? 'prep' : 'push')}>{t('previewReminder')}</button>
            {([10, 15, 30] as const).map((minutes) => <button key={minutes} disabled={busy} onClick={() => state.next && snoozeBy(state.next.slotId, minutes)}>{t('snooze')} {minutes} min</button>)}</div>
          {snooze && <p role="status">{t('snoozed')} {snooze}</p>}
        </> : <p>{t('noReminder')}</p>}
      </Panel></div>
      <Panel><h2>{t('push')}</h2><span className="db-tag">{t(state.push)}</span>
        <p>{t('pushDisclosure')}</p>{iosHint && <div className="db-notice">{t('iosNotice')}</div>}
        <div className="db-actions">
          {state.push === 'active' || state.push === 'paused' || state.push === 'cancelPending' || state.push === 'cancelFailed'
            ? <button disabled={busy} onClick={() => action(reminders.disablePush)}>{t('disablePush')}</button>
            : <button className="db-primary" disabled={busy || state.push === 'unsupported' || state.push === 'denied'} onClick={() => action(reminders.enablePush)}>{t('enablePush')}</button>}
          <button disabled={busy} onClick={() => action(() => reminders.pause(state.pausedUntil ? null : pauseUntil()))}>{t(state.pausedUntil ? 'resume' : 'pause')}</button>
        </div>
        <form onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          void action(() => reminders.setQuietHours({ start: String(values.get('start')), end: String(values.get('end')) }));
        }}><h3>{t('quietHours')}</h3><div className="db-actions">
          <label className="db-stack">{t('from')}<input type="time" name="start" defaultValue={state.quietHours?.start ?? '22:00'} required /></label>
          <label className="db-stack">{t('to')}<input type="time" name="end" defaultValue={state.quietHours?.end ?? '07:00'} required /></label>
        </div><div className="db-actions"><button disabled={busy}>{t('save')}</button>{state.quietHours && <button type="button" disabled={busy} onClick={() => action(() => reminders.setQuietHours(null))}>{t('remove')}</button>}</div></form>
      </Panel>
    </div>}
  </>;
}
