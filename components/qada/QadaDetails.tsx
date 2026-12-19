'use client';

import { useState } from 'react';
import type { AppError, Lang } from '@/lib/contracts/common';
import { entryCount, type PrayerType, type QadaLogEntry } from '@/lib/contracts/qada';
import { TIME_ZONE, dayNumber, fromDayNumber, localDate } from '@/lib/clock';
import { useQada } from '@/lib/ports/context';
import { CompletionSheet } from './CompletionSheet';
import { Panel, PortError, Sheet, prayerNames, rakaat, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

export type GuideContent = {
  steps: { ar?: string; rumi?: string; text: Record<Lang, string> }[];
  sources: { title: string; url: string; publisher: string }[];
};

export function QadaGuide({ prayer, content, previewAudio = false }: { prayer: PrayerType; content?: GuideContent; previewAudio?: boolean }) {
  const { t, lang, navigate } = useDaybreak();
  const [confirm, setConfirm] = useState(false);
  const [listening, setListening] = useState(false);
  return <>
    <div className="db-row"><div><p>{t('writtenGuide')}</p><h1>{prayerNames[prayer]}</h1></div><button onClick={() => navigate('qada')}>{t('back')}</button></div>
    <div className="db-grid"><Panel className="db-hero"><span className="db-tag">{t('writtenGuide')}</span>
      <h2>{rakaat[prayer]} {t('rakaat')}</h2><p>{t('guidePrepare')}</p>
      <button className="db-primary" onClick={() => setConfirm(true)}>{t('completedPrayer')}</button></Panel>
      <Panel><h2>{t('guideSteps')}</h2>
        {previewAudio && <><button onClick={() => setListening(!listening)}>{t(listening ? 'stopAudio' : 'listen')}</button>
        {listening && <p role="status">{t('samplePlayback')}</p>}</>}
        {content ? <><ol className="db-stack">
          {content.steps.map((step, index) => <li key={index} className="db-item"><p>{step.text[lang]}</p>
            {step.ar && <p lang="ar" dir="rtl">{step.ar}</p>}{step.rumi && <small>{step.rumi}</small>}</li>)}
        </ol><h3>{t('sources')}</h3>{content.sources.map((source) =>
          <div className="db-item" key={source.url}><a href={source.url}>{source.title}</a><p>{source.publisher}</p></div>)}</> :
          <p>{t('guideUnavailable')}</p>}
      </Panel></div>
    {confirm && <CompletionSheet prayer={prayer} source="guide" close={() => setConfirm(false)} />}
  </>;
}

export function QadaHistory() {
  const { t, lang, refresh, navigate } = useDaybreak();
  const qada = useQada();
  const { result, retry } = usePortResult(qada.listHistory);
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<QadaLogEntry>();
  const [logging, setLogging] = useState(false);
  async function remove(id: string) {
    setBusy(true);
    setError(undefined);
    const outcome = await qada.undoCompletion(id); // undone entries leave the logbook and go back into what is left
    setBusy(false);
    setRemoving(undefined);
    if (outcome.ok) refresh();
    else setError(outcome.error);
  }
  const locale = lang === 'ms' ? 'ms-MY' : 'en-MY';
  const time = (iso: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TIME_ZONE }).format(new Date(iso));
  const today = result?.ok ? localDate(new Date()) : ''; // read the clock only after load: never during prerender
  const yesterday = today && fromDayNumber(dayNumber(today) - 1);
  const dayLabel = (date: string) => date === today ? t('today') : date === yesterday ? t('yesterday')
    : new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  const entries = result?.ok ? result.value.filter((entry) => entry.state === 'active') : []; // newest first (logRepo.list)
  const days = [...new Set(entries.map((entry) => entry.localDate))];
  const sum = (list: QadaLogEntry[]) => list.reduce((n, entry) => n + entryCount(entry), 0);
  const label = (entry: QadaLogEntry) => `${entryCount(entry)} ${prayerNames[entry.prayer]}`;
  return <>
    <div className="db-row"><h1>{t('history')}</h1><button onClick={() => navigate('qada')}>{t('back')}</button></div>
    {error && <PortError error={error} />}
    {!result && <p role="status">{t('loading')}</p>}
    {result && !result.ok && <Panel><PortError error={result.error} retry={retry} /></Panel>}
    {result?.ok && (entries.length ? <>
      <Panel><div className="db-row"><div><small>{t('historyTotal')}</small><p className="db-metric">{sum(entries)}</p></div>
        <div><small>{t('historyToday')}</small><p className="db-metric">{sum(entries.filter((entry) => entry.localDate === today))}</p></div></div>
        <p>{t('historyLast').replace('{prayer}', prayerNames[entries[0].prayer]).replace('{time}', `${dayLabel(entries[0].localDate)} ${time(entries[0].recordedAt)}`)}</p></Panel>
      <Panel>{days.map((day) => <div key={day} className="db-stack" style={{ gap: 0 }}>
        <h2 className="db-history-day">{dayLabel(day)}</h2>
        {entries.filter((entry) => entry.localDate === day).map((entry) => <div key={entry.completionId} className="db-row db-item">
          <div><strong>{prayerNames[entry.prayer]} · {entryCount(entry)}</strong><p><small>{time(entry.recordedAt)} · {t(`source.${entry.source}`)}</small></p></div>
          <button disabled={busy} aria-label={`${t('deleteEntry')}: ${label(entry)}`} onClick={() => setRemoving(entry)}>{t('delete')}</button>
        </div>)}
      </div>)}</Panel>
    </> : <Panel><p>{t('historyEmpty')}</p><button className="db-primary" onClick={() => setLogging(true)}>{t('logPrayer')}</button></Panel>)}
    {removing && <Sheet title={t('deleteEntryTitle')} close={() => { if (!busy) setRemoving(undefined); }}>
      <p>{t('deleteEntryBody').replace('{n} {prayer}', label(removing))}</p>
      <div className="db-sheet-actions"><button disabled={busy} onClick={() => setRemoving(undefined)}>{t('cancel')}</button>
        <button className="db-danger" disabled={busy} onClick={() => remove(removing.completionId)}>{t('delete')}</button></div></Sheet>}
    {logging && <CompletionSheet source="logPrayer" close={() => setLogging(false)} />}
  </>;
}
