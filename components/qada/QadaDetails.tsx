'use client';

import { useState } from 'react';
import type { AppError, Lang } from '@/lib/contracts/common';
import type { PrayerType } from '@/lib/contracts/qada';
import { useQada } from '@/lib/ports/context';
import { CompletionSheet } from './CompletionSheet';
import { Panel, PortError, prayerNames, rakaat, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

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
  const { t, refresh, navigate } = useDaybreak();
  const qada = useQada();
  const { result, retry } = usePortResult(qada.listHistory);
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  async function undo(id: string) {
    setBusy(true);
    setError(undefined);
    const outcome = await qada.undoCompletion(id);
    setBusy(false);
    if (outcome.ok) refresh();
    else setError(outcome.error);
  }
  return <>
    <div className="db-row"><h1>{t('history')}</h1><button onClick={() => navigate('qada')}>{t('back')}</button></div>
    <Panel>
      {!result && <p role="status">{t('loading')}</p>}
      {error && <PortError error={error} />}
      {result?.ok ? result.value.length ? result.value.map((entry) => <div key={entry.completionId} className="db-row db-item">
        <div><strong>{prayerNames[entry.prayer]}</strong><p>{entry.localDate}</p></div>
        {entry.state === 'active' ? <button disabled={busy} onClick={() => undo(entry.completionId)}>{t('undo')}</button> : <span>{t('undone')}</span>}
      </div>) : <p>{t('historyEmpty')}</p> : result && <PortError error={result.error} retry={retry} />}
    </Panel>
  </>;
}
