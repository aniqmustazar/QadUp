'use client';

import { useRef, useState } from 'react';
import type { AppError } from '@/lib/contracts/common';
import { loggablePrayers, type LogCompletionInput, type PrayerType } from '@/lib/contracts/qada';
import { useQada } from '@/lib/ports/context';
import { Icon } from '@/components/shell/navigation-icons';
import { PortError, Sheet, prayerNames, rakaat, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

export function CompletionSheet({ prayer, source, close }: {
  prayer?: PrayerType; source: LogCompletionInput['source']; close: () => void;
}) {
  const { t, refresh, navigate } = useDaybreak();
  const qada = useQada();
  const id = useRef<string>(null);
  const busy = useRef(false);
  const [picked, setPicked] = useState(prayer);
  const [count, setCount] = useState(1);
  const [saved, setSaved] = useState<{ n: number; status: 'saved' | 'alreadySaved' }>();
  const [undone, setUndone] = useState(false);
  const [error, setError] = useState<AppError>();
  const today = usePortResult(qada.loadToday).result;
  const state = today?.ok ? today.value : undefined;
  const remaining = state && state.kind !== 'setup' ? state.plan.remaining : undefined;
  const options = remaining ? loggablePrayers(remaining) : [];
  // One planned prayer: skip the picker. `picked` is frozen on save so a finished prayer keeps its success view.
  const selected = picked ?? (options.length === 1 ? options[0] : undefined);
  const max = selected && remaining ? remaining[selected] ?? 0 : 0;
  const n = Math.min(count, Math.max(max, 1));

  async function save() {
    if (!selected || busy.current) return;
    busy.current = true;
    id.current ??= crypto.randomUUID();
    setPicked(selected);
    setError(undefined);
    setUndone(false);
    const result = await qada.logCompletion({ completionId: id.current, prayer: selected, source, count: n });
    busy.current = false;
    if (result.ok) { setSaved({ n, status: result.value.status }); refresh(); }
    else setError(result.error);
  }
  async function undo() {
    if (!id.current || busy.current) return;
    busy.current = true;
    setError(undefined);
    const result = await qada.undoCompletion(id.current);
    busy.current = false;
    if (result.ok) { id.current = null; setSaved(undefined); setUndone(true); refresh(); }
    else setError(result.error);
  }

  const name = selected ? prayerNames[selected] : '';
  let body;
  if (!today) body = <p role="status">{t('loading')}</p>;
  else if (!today.ok) body = <PortError error={today.error} />;
  else if (saved) body = <>
    <p role="status">{saved.status === 'alreadySaved' ? t('alreadySaved') : t('savedN').replace('{n}', String(saved.n)).replace('{prayer}', name)}</p>
    <div className="db-sheet-actions"><button onClick={undo}>{t('undo')}</button><button className="db-primary" onClick={close}>{t('finish')}</button></div>
  </>;
  else if (selected && max > 0) body = <>
    <div><h3>{name}</h3><p>{rakaat[selected]} {t('rakaat')} · {max} {t('left')}</p></div>
    {undone && <p role="status">{t('undone')}</p>}
    {max > 1 && <div className="db-stepper" role="group" aria-label={t('quantity')}>
      <button aria-label={t('fewer')} disabled={n <= 1} onClick={() => setCount(n - 1)}><Icon name="minus" /></button>
      <output aria-live="polite">{n}</output>
      <button aria-label={t('more')} disabled={n >= max} onClick={() => setCount(n + 1)}><Icon name="plus" /></button>
    </div>}
    <div className="db-sheet-actions"><button className="db-primary" onClick={save}>{t('logCount').replace('{n}', String(n)).replace('{prayer}', name)}</button></div>
  </>;
  else if (selected) body = <div className="db-notice"><p>{t(remaining?.[selected] === 0 ? 'error.nothingRemaining' : 'error.notInPlan')}</p></div>;
  else if (options.length) body = <div className="db-prayer-list">{options.map((item) =>
    <button key={item} onClick={() => setPicked(item)}><strong>{prayerNames[item]}</strong><small>{remaining![item]} {t('left')}</small></button>)}</div>;
  else body = <><div className="db-notice"><p>{t(state?.kind === 'setup' ? 'error.noPlan' : 'nothingToLog')}</p></div>
    {state?.kind === 'setup' && <div className="db-sheet-actions"><button className="db-primary" onClick={() => { close(); navigate('qada'); }}>{t('createPlan')}</button></div>}</>;

  return <Sheet title={t(selected || saved ? 'confirmPrayer' : 'pickPrayer')} close={() => { if (!busy.current) close(); }}>
    {body}
    {error && <PortError error={error} retry={saved ? undo : save} />}
  </Sheet>;
}
