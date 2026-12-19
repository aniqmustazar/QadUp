'use client';

import { useRef, useState } from 'react';
import type { AppError } from '@/lib/contracts/common';
import { PRAYERS, type LogCompletionInput, type PrayerType } from '@/lib/contracts/qada';
import { useQada } from '@/lib/ports/context';
import { PortError, Sheet, prayerNames, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

export function CompletionSheet({ prayer, source, close }: {
  prayer?: PrayerType; source: LogCompletionInput['source']; close: () => void;
}) {
  const { t, refresh } = useDaybreak();
  const qada = useQada();
  const id = useRef<string>(null);
  const busy = useRef(false);
  const [selected, setSelected] = useState(prayer);
  const [status, setStatus] = useState<'ready' | 'saving' | 'saved' | 'alreadySaved' | 'undone'>('ready');
  const [error, setError] = useState<AppError>();
  const today = usePortResult(qada.loadToday).result;
  const remaining = today?.ok && today.value.kind !== 'setup' ? today.value.plan.remaining : undefined;
  async function save() {
    if (!selected || busy.current) return;
    busy.current = true;
    id.current ??= crypto.randomUUID();
    setStatus('saving');
    setError(undefined);
    const result = await qada.logCompletion({ completionId: id.current, prayer: selected, source });
    busy.current = false;
    if (result.ok) { setStatus(result.value.status); refresh(); }
    else { setStatus('ready'); setError(result.error); }
  }
  async function undo() {
    if (!id.current || busy.current) return;
    busy.current = true;
    setError(undefined);
    const result = await qada.undoCompletion(id.current);
    busy.current = false;
    if (result.ok) { setStatus('undone'); refresh(); }
    else setError(result.error);
  }
  const saved = status === 'saved' || status === 'alreadySaved';
  return <Sheet title={t(selected ? 'confirmPrayer' : 'pickPrayer')} close={() => { if (!busy.current) close(); }}>
    {selected ? <h3>{prayerNames[selected]}</h3> : <div className="db-prayer-grid">{PRAYERS.map((item) =>
      <button key={item} onClick={() => setSelected(item)}><strong>{prayerNames[item]}</strong>
        {remaining && <small>{remaining[item] === null ? t('unknown') : `${remaining[item]} ${t('left')}`}</small>}</button>)}</div>}
    {status !== 'ready' && <p role="status">{t(status)}</p>}
    {error && <PortError error={error} retry={saved ? undo : save} />}
    {selected && status === 'ready' && <button className="db-primary" onClick={save}>{t('completedPrayer')}</button>}
    {saved && <button onClick={undo}>{t('undo')}</button>}
  </Sheet>;
}
