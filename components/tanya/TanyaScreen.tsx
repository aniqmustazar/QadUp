'use client';

import { useEffect, useRef, useState } from 'react';
import type { AppError, Lang } from '@/lib/contracts/common';
import { TRANSCRIBE_MAX_BYTES, type Citation, type RecorderState, type TanyaAnswer, type TanyaSavePreference } from '@/lib/contracts/tanya';
import { useTanya } from '@/lib/ports/context';
import { Panel, PortError, Sheet, useDaybreak, usePortResult } from '@/components/ui/Daybreak';
import { JourneyFlow } from './JourneyFlow';

type Exchange = { question: string; answer: TanyaAnswer };
type ThreadMessage = { role: 'user' | 'assistant'; text: string; answer?: TanyaAnswer };

function messagesFromThread(value: unknown): Exchange[] {
  // TODO(contract): use the shared thread view when openThread has a typed result.
  if (typeof value !== 'object' || value === null || !('messages' in value) || !Array.isArray(value.messages)) return [];
  const messages = value.messages as ThreadMessage[];
  return messages.flatMap((message, index) => message.role === 'assistant' && message.answer ?
    [{ question: messages[index - 1]?.text ?? '', answer: message.answer }] : []);
}

function AnswerCard({ answer, embedBlocked }: { answer: TanyaAnswer; embedBlocked: boolean }) {
  const { t } = useDaybreak();
  const [citation, setCitation] = useState<Citation>();
  const [clipIndex, setClipIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const start = useRef(0);
  if (answer.status === 'limitation') return <Panel><h2>{t('limitation')}</h2><p>{t(answer.reason)}</p>
    {answer.routes.map((route) => <a key={route.routeId} href={route.url}>{route.name}</a>)}</Panel>;
  if (answer.status === 'general') return <Panel><span className="db-tag">{t('aiGeneral')}</span>
    <p className="db-message">{answer.text}</p><p><small>{t('aiGeneralNote')}</small></p>
    {answer.routes.map((route) => <a key={route.routeId} href={route.url} target="_blank" rel="noreferrer">{route.name}</a>)}</Panel>;

  const citations = answer.status === 'faq' ? answer.faq.citations : answer.citations;
  const text = answer.status === 'faq' ? answer.faq.answer : answer.text;
  const clips = answer.status === 'answered' ? answer.videos.slice(0, 3) : [];
  const clip = clips[clipIndex];
  function move(index: number) {
    setClipIndex(Math.max(0, Math.min(clips.length - 1, index)));
    setPlaying(false);
  }
  return <Panel>
    <span className="db-tag">{t(answer.status === 'answered' ? 'aiAssisted' : 'verifiedFaq')}</span>
    {answer.status === 'faq' && <h2>{answer.faq.question}</h2>}
    {answer.status === 'answered' && answer.authority && <p>{answer.authority.jurisdiction} · {answer.authority.note}</p>}
    <p className="db-message">{text.split(/(\[\d+\])/).map((part, index) => {
      const match = /^\[(\d+)\]$/.exec(part);
      const source = match ? citations.find(({ marker }) => marker === Number(match[1])) : undefined;
      return source ? <button key={index} className="db-inline-marker" onClick={() => setCitation(source)} aria-label={`${t('sources')} ${source.marker}`}>{source.marker}</button> : part;
    })}</p>
    {citations.length > 0 && <button onClick={() => setCitation(citations[0])}>{t('sources')}</button>}
    {clip && <div className="db-stack db-item" role="group" aria-label={t('relatedTalks')}
      onTouchStart={(event) => { start.current = event.changedTouches[0].clientX; }}
      onTouchEnd={(event) => { const delta = event.changedTouches[0].clientX - start.current; if (Math.abs(delta) > 60) move(clipIndex + (delta < 0 ? 1 : -1)); }}>
      <h3>{clip.title}</h3><p>{clip.platform} · {clip.language.toUpperCase()} · {Math.floor(clip.durationSec / 60)}:{String(clip.durationSec % 60).padStart(2, '0')}</p>
      <details><summary>{clip.speaker.name}</summary><p>{t('speakerDetails')}</p></details>
      {clip.withdrawn ? <span className="db-tag">{t('withdrawn')}</span> : <>
        <p>{t('playbackDisclosure')}</p>
        {playing ? <p role="status">{t(embedBlocked ? 'embedBlocked' : 'samplePlayback')}</p> : <button onClick={() => setPlaying(true)}>{t('play')}</button>}
      </>}
      <div className="db-row"><button disabled={clipIndex === 0} onClick={() => move(clipIndex - 1)}>{t('previous')}</button>
        <span aria-live="polite">{clipIndex + 1} / {clips.length}</span><button disabled={clipIndex === clips.length - 1} onClick={() => move(clipIndex + 1)}>{t('next')}</button></div>
    </div>}
    {citation && <Sheet title={t('sources')} close={() => setCitation(undefined)}>{citation.sources.map((source) => <div className="db-stack db-item" key={source.sourceId}>
      <h3>{source.title}</h3><p>{source.publisher}{source.publishedAt ? ` · ${source.publishedAt}` : ''}</p>
      {source.withdrawn ? <span className="db-tag">{t('withdrawn')}</span> : <><p>{source.excerpt}</p><a href={source.url} target="_blank" rel="noreferrer">{t('openOriginal')}</a></>}
    </div>)}</Sheet>}
  </Panel>;
}

export function TanyaScreen({ startHistory = false, embedBlocked = false, reportAddress, initialExchanges = [] }: {
  startHistory?: boolean; embedBlocked?: boolean; reportAddress?: string; initialExchanges?: Exchange[];
}) {
  const { t, lang, refresh } = useDaybreak();
  const tanya = useTanya();
  const [saveChoice, setSaveChoice] = useState<TanyaSavePreference>();
  const [answerLanguage, setAnswerLanguage] = useState<Lang>();
  const [draft, setDraft] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>(initialExchanges);
  const [recorder, setRecorder] = useState<RecorderState>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<AppError>();
  const [history, setHistory] = useState(startHistory);
  const [choose, setChoose] = useState(false);
  const [clear, setClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [retrySend, setRetrySend] = useState(false);
  const [journey, setJourney] = useState(false);
  const thread = useRef<string>(null);
  const sendId = useRef<string>(null);
  const audio = useRef<Blob>(null);
  const recording = useRef(false);
  const provider = useRef(tanya);
  const threads = usePortResult(tanya.listThreads);
  useEffect(() => {
    let active = true;
    tanya.getSavePreference().then((value) => { if (active) setSaveChoice(value); });
    return () => { active = false; };
  }, [tanya]);
  useEffect(() => () => { if (recording.current) provider.current.cancelRecording(); }, []);

  async function stop() {
    if (!recording.current) return;
    recording.current = false;
    const result = await tanya.stopRecording();
    if (!result.ok) { setRecorder('error'); setError(result.error); return; }
    if (result.value.size > TRANSCRIBE_MAX_BYTES) {
      setRecorder('error');
      setError({ category: 'payload_too_large', messageKey: 'error.payloadTooLarge', retryable: false });
      return;
    }
    audio.current = result.value;
    setRecorder('consent');
  }
  const stopCurrent = useRef(stop);
  useEffect(() => { stopCurrent.current = stop; });
  useEffect(() => {
    if (recorder !== 'recording') return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const seconds = Math.min(30, Math.floor((Date.now() - started) / 1000));
      setElapsed(seconds);
      if (seconds === 30) void stopCurrent.current();
    }, 250);
    return () => window.clearInterval(timer);
  }, [recorder]);

  async function record() {
    setBusy(true);
    setError(undefined);
    const result = await tanya.startRecording();
    setBusy(false);
    if (!result.ok) { setRecorder('error'); setError(result.error); return; }
    recording.current = true;
    setElapsed(0);
    setRecorder('recording');
  }
  function cancelRecording() {
    if (recording.current) tanya.cancelRecording();
    recording.current = false;
    audio.current = null;
    setRecorder('idle');
  }
  async function transcribe() {
    if (!audio.current) return;
    const blob = audio.current;
    audio.current = null;
    setRecorder('uploading');
    setError(undefined);
    const result = await tanya.transcribe(blob, true);
    if (!result.ok) { setRecorder('error'); setError(result.error); return; }
    sendId.current = null;
    setDraft(result.value.transcript);
    setRecorder('transcript');
  }
  async function savePref(value: 'save' | 'noSave') {
    setBusy(true);
    setError(undefined);
    const result = await tanya.setTanyaSavePreference(value);
    setBusy(false);
    if (result.ok) { setSaveChoice(value); setChoose(false); }
    else setError(result.error);
  }
  function changeDraft(value: string) {
    setRetrySend(false);
    sendId.current = null;
    setDraft(value);
  }
  async function send() {
    if (busy || !saveChoice || !draft.trim() || draft.length > 1000) return;
    setBusy(true);
    setSending(true);
    setRetrySend(false);
    setError(undefined);
    const question = draft.trim();
    thread.current ??= crypto.randomUUID();
    sendId.current ??= crypto.randomUUID();
    const result = await tanya.ask({ messageId: sendId.current, threadId: thread.current, question, answerLanguage: answerLanguage ?? lang, appLanguage: lang });
    setBusy(false);
    setSending(false);
    if (!result.ok) { setError(result.error); setRetrySend(true); return; }
    setExchanges((old) => [...old, { question, answer: result.value }]);
    setDraft('');
    sendId.current = null;
    setRecorder('idle');
    refresh();
  }
  async function reopen(id: string) {
    setBusy(true);
    setError(undefined);
    const result = await tanya.openThread(id);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    thread.current = id;
    sendId.current = null;
    setExchanges(messagesFromThread(result.value));
    setDraft('');
    setHistory(false);
  }
  async function deleteThread(id?: string) {
    setBusy(true);
    setError(undefined);
    const result = id ? await tanya.deleteThread(id) : await tanya.clearTanyaHistory();
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    if (!id || id === thread.current) newChat();
    setClear(false);
    refresh();
  }
  function newChat() {
    thread.current = null;
    sendId.current = null;
    setExchanges([]);
    setDraft('');
    cancelRecording();
  }
  return <>
    <div className="db-row"><h1>{t('tanya')}</h1><div className="db-actions">
      <button disabled={busy} onClick={() => { newChat(); setHistory(false); }}>{t('newChat')}</button>
      <button disabled={busy} aria-pressed={history} onClick={() => setHistory(!history)}>{t('chatHistory')}</button>
    </div></div>
    {error && <PortError error={error} retry={retrySend && !history ? send : undefined} />}
    {journey && !history ? <JourneyFlow close={() => setJourney(false)} /> : history ? <Panel><h2>{t('chatHistory')}</h2>
      {!threads.result && <p role="status">{t('loading')}</p>}
      {threads.result?.ok ? threads.result.value.length ? <>
        {threads.result.value.map((item) => <div className="db-row db-item" key={item.threadId}>
          <button disabled={busy} onClick={() => reopen(item.threadId)}>{item.title}</button>
          <button disabled={busy} onClick={() => deleteThread(item.threadId)}>{t('delete')}</button></div>)}
        <button onClick={() => setClear(true)}>{t('clearHistory')}</button>
      </> : <p>{t('historyEmpty')}</p> : threads.result && <PortError error={threads.result.error} retry={threads.retry} />}
    </Panel> : <div className="db-grid">
      <Panel><div aria-hidden="true" className="db-orb db-voice" /><h2>{t('askTitle')}</h2>
        <button className="db-method" onClick={() => setJourney(true)}><strong>{t('journeyStart')}</strong><small>{t('journeyStartHint')}</small></button>
        <p>{t('tanyaDisclosure')}</p>
        {(saveChoice === null || choose) ? <div className="db-stack"><h3>{t('saveChoice')}</h3><p>{t('profileDisclosure')}</p>
          <div className="db-actions"><button disabled={busy} onClick={() => savePref('save')}>{t('saveDevice')}</button>
            <button disabled={busy} onClick={() => savePref('noSave')}>{t('noSave')}</button></div>
        </div> : saveChoice && <button disabled={busy} onClick={() => setChoose(true)}>{t('changeChoice')}</button>}
        <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <label className="db-stack">{t(recorder === 'transcript' ? 'editableTranscript' : 'question')}
            <textarea rows={4} value={draft} onChange={(event) => changeDraft(event.target.value)} aria-invalid={draft.length > 1000} />
          </label>
          <p aria-live="polite">{draft.length} / 1,000 {draft.length > 1000 && t('questionTooLong')}</p>
          <button type="button" disabled={busy} onClick={() => changeDraft(t('suggestedQuestion'))}>{t('suggestedQuestion')}</button>
          <label className="db-stack">{t('answerLanguage')}<select value={answerLanguage ?? lang} onChange={(event) => {
            setAnswerLanguage(event.target.value as Lang); sendId.current = null;
          }}><option value="en">English</option><option value="ms">Bahasa Melayu</option></select></label>
          <div className="db-actions">
            <button type="submit" className="db-primary" disabled={busy || !saveChoice || !draft.trim() || draft.length > 1000}>{t(sending ? 'sending' : 'send')}</button>
            {recorder === 'recording' ? <><button type="button" onClick={stop}>{t('stopRecording')}</button><button type="button" onClick={cancelRecording}>{t('cancel')}</button></> :
              <button type="button" disabled={busy || recorder === 'uploading' || recorder === 'consent'} onClick={record}>{t('record')}</button>}
          </div>
          {recorder === 'recording' && <p role="status">{t('recording')} · {elapsed} / 30 {t('seconds')} · 3 MB</p>}
          {recorder === 'uploading' && <p role="status">{t('transcribing')}</p>}
        </form>
      </Panel>
      <div className="db-stack">{exchanges.map(({ question, answer }) => <div className="db-stack" key={answer.messageId}>
        <p className="db-question-bubble db-message">{question}</p><AnswerCard answer={answer} embedBlocked={embedBlocked} />
        {reportAddress && <a href={`mailto:${reportAddress}?subject=${encodeURIComponent(t('reportIssue'))}&body=${encodeURIComponent(answer.messageId)}`}>{t('reportIssue')}</a>}
      </div>)}</div>
    </div>}
    {recorder === 'consent' && <Sheet title={t('transcriptConsent')} close={cancelRecording}>
      <p>{t('voiceDisclosure')}</p><div className="db-actions"><button onClick={cancelRecording}>{t('cancel')}</button>
      <button className="db-primary" onClick={transcribe}>{t('transcribe')}</button></div>
    </Sheet>}
    {clear && <Sheet title={t('clearHistory')} close={() => setClear(false)}><p>{t('clearHistoryConfirm')}</p>
      <div className="db-actions"><button onClick={() => setClear(false)} disabled={busy}>{t('cancel')}</button>
        <button className="db-primary" onClick={() => deleteThread()} disabled={busy}>{t('clearHistory')}</button></div></Sheet>}
  </>;
}
