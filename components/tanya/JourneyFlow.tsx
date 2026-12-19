'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { AppError } from '@/lib/contracts/common';
import type { Busy } from '@/lib/contracts/journey';
import { PRAYERS, type PrayerType } from '@/lib/contracts/qada';
import { localDate } from '@/lib/clock';
import { addDays } from '@/lib/schedule';
import { createApplier } from '@/lib/qada/applyJourney';
import { MAX_PER_SESSION, goalFit, historyCounts, knownTotal, slotsPerWeek, toScheduleSlots, unclearBlocks, weekPlan, weeksToFinish, type Counts, type Window } from '@/lib/qada/journey';
import { useQada, useReminders, useTanya } from '@/lib/ports/context';
import { Panel, PortError, prayerNames, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

type Stage = 'history' | 'estimate' | 'routine' | 'apply' | 'done';
type Turn = { role: 'user' | 'assistant'; text: string };
const UNKNOWN: Counts = { subuh: null, zohor: null, asar: null, maghrib: null, isyak: null };
const MAX_SIDE = 1600;

/** Draw black boxes over names or IDs, then re-encode through canvas (drops EXIF and anything not drawn). */
function Redactor({ file, send, busy }: { file: File; send: (dataUrl: string) => void; busy: boolean }) {
  const { t } = useDaybreak();
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<ImageBitmap>(null);
  const [boxes, setBoxes] = useState<[number, number, number, number][]>([]);
  const start = useRef<[number, number]>(null);
  function paint(list = boxes, live?: [number, number, number, number]) {
    const c = canvas.current, img = image.current;
    if (!c || !img) return;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, c.width, c.height);
    g.fillStyle = '#000';
    for (const [x, y, w, h] of live ? [...list, live] : list) g.fillRect(x, y, w, h);
  }
  useEffect(() => {
    void createImageBitmap(file).then((img) => {
      const c = canvas.current;
      if (!c) return;
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      image.current = img;
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    });
  }, [file]);
  const point = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) * e.currentTarget.width / r.width, (e.clientY - r.top) * e.currentTarget.height / r.height];
  };
  const box = (a: [number, number], b: [number, number]): [number, number, number, number] => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
  return <div className="db-stack">
    <p><small>{t('journeyRedactHint')}</small></p>
    <canvas ref={canvas} className="db-redact" aria-label={t('journeyRedactHint')}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); }}
      onPointerMove={(e) => { if (start.current) paint(boxes, box(start.current, point(e))); }}
      onPointerUp={(e) => { if (!start.current) return; const b = box(start.current, point(e)); start.current = null; if (b[2] > 4 && b[3] > 4) { const next = [...boxes, b]; setBoxes(next); paint(next); } }} />
    <div className="db-actions">
      <button type="button" disabled={!boxes.length} onClick={() => { const next = boxes.slice(0, -1); setBoxes(next); paint(next); }}>{t('undo')}</button>
      <button type="button" className="db-primary" disabled={busy} onClick={() => canvas.current && send(canvas.current.toDataURL('image/jpeg', 0.85))}>{t(busy ? 'loading' : 'journeySendImage')}</button>
    </div>
  </div>;
}

export function JourneyFlow({ close }: { close: () => void }) {
  const { t, lang, navigate, refresh } = useDaybreak();
  const tanya = useTanya();
  const qada = useQada();
  const reminders = useReminders();
  const today = usePortResult(qada.loadToday).result;
  const existing = today?.ok && today.value.kind !== 'setup' ? today.value.plan : undefined;
  const days = t('dayNames').split('|');

  const [stage, setStage] = useState<Stage>('history');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [label, setLabel] = useState<string | null>(null);
  const [weeks, setWeeks] = useState<number | null>(null);
  const [perWeek, setPerWeek] = useState<Counts>(UNKNOWN);
  const [editing, setEditing] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [counts, setCounts] = useState<Counts>(UNKNOWN);   // confirmed draft; saved only on Apply
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError>();
  const [mode, setMode] = useState<'upload' | 'type'>('upload');
  const [file, setFile] = useState<File>();
  const [typed, setTyped] = useState('');
  const [rows, setRows] = useState<Busy[]>([]);
  const [unclear, setUnclear] = useState<string[]>([]);
  const [windows, setWindows] = useState<Window[]>([{ time: '13:30', backup: false }, { time: '20:30', backup: false }, { time: '17:00', backup: true }]);
  const [buffer, setBuffer] = useState(15);
  const [perSession, setPerSession] = useState(1);
  const [goalMonths, setGoalMonths] = useState('');
  const [openDay, setOpenDay] = useState<number>();
  const [before, setBefore] = useState<number | null | undefined>();   // weeks to finish before the last busy-time edit
  const [replaceOk, setReplaceOk] = useState(false);
  const [applyState, setApplyState] = useState<'idle' | 'saving' | 'scheduleFailed' | 'stale'>('idle');
  const [push, setPush] = useState<'idle' | 'on' | 'failed'>('idle');
  const apply = useRef(createApplier(qada));
  const draftId = useRef(crypto.randomUUID());

  const total = knownTotal(counts);
  const week = useMemo(() => weekPlan(rows, windows, buffer), [rows, windows, buffer]);
  const slots = slotsPerWeek(week);
  const perWeekNow = slots * perSession;
  const finish = total > 0 ? weeksToFinish(total, perWeekNow) : null;
  const faster = Math.min(perSession * 2, MAX_PER_SESSION);
  const goal = goalMonths && total > 0 ? goalFit(total, Math.max(1, Math.round(Number(goalMonths) * 52 / 12)), slots) : undefined;
  const dateIn = (w: number) => new Intl.DateTimeFormat(lang === 'ms' ? 'ms-MY' : 'en-MY', { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(`${addDays(localDate(new Date()), w * 7)}T00:00:00Z`));
  const fill = (key: Parameters<typeof t>[0], values: Record<string, string | number>) =>
    Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(key));

  async function sendHistory() {
    const next = [...turns, { role: 'user' as const, text: draft.trim() }];
    setBusy(true);
    setError(undefined);
    const out = await tanya.journeyHistory(next, lang);
    setBusy(false);
    if (!out.ok) { setError(out.error); return; }   // the typed text stays in the box for Retry
    setDraft('');
    const h = out.value;
    // Ask again only while something needed is missing; otherwise the editable estimate card is the confirmation.
    const missing = h.approximateWeeks === null || PRAYERS.every((p) => h.missedPerWeek[p] === null);
    if (h.questions.length && missing) { setTurns([...next, { role: 'assistant', text: h.questions.join(' ') }]); return; }
    setNotes(h.questions);
    setTurns(next);
    setLabel(h.periodLabel);
    setWeeks(h.approximateWeeks);
    setPerWeek(h.missedPerWeek);
    setStage('estimate');
  }
  async function readRoutine(input: { image?: string; text?: string }) {
    if (input.image && input.image.length > 5_500_000) { setError({ category: 'payload_too_large', messageKey: 'error.payloadTooLarge', retryable: false }); return; }
    setBusy(true);
    setError(undefined);
    const out = await tanya.journeyRoutine(input, lang);
    setBusy(false);
    if (!out.ok) { setError(out.error); return; }   // manual rows below stay available
    setBefore(undefined);
    setRows(out.value.busy);
    setUnclear(out.value.unclearCells);
    setFile(undefined);
  }
  function editRows(next: Busy[]) { setBefore(finish); setRows(next); }
  async function runApply() {
    setApplyState('saving');
    setError(undefined);
    const entries = PRAYERS.map((prayer) => ({ kind: 'count' as const, prayer, value: counts[prayer] }));
    const out = await apply.current({ draftId: draftId.current, baseRevision: existing?.revision ?? null, entries }, toScheduleSlots(week, perSession));
    if (out.stage === 'done') { refresh(); setApplyState('idle'); setStage('done'); return; }
    setError(out.error);
    setApplyState(out.stage === 'schedule' ? 'scheduleFailed' : out.error.category === 'stale_revision' ? 'stale' : 'idle');
    if (out.error.category === 'stale_revision') refresh();
  }
  const validRow = (b: Busy) => /^\d\d:\d\d$/.test(b.start) && /^\d\d:\d\d$/.test(b.end) && b.end > b.start;

  return <Panel>
    <div className="db-row"><span className="db-tag">{t('journeyTitle')}</span><button onClick={close} disabled={applyState === 'saving'}>{t('cancel')}</button></div>
    {error && <PortError error={error} />}

    {stage === 'history' && <div className="db-stack">
      <p className="db-message">{t('journeyIntro')}</p>
      {turns.map((turn, i) => <p key={i} className={`db-message ${turn.role === 'user' ? 'db-question-bubble' : ''}`}>{turn.text}</p>)}
      <form className="db-stack" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) void sendHistory(); }}>
        <label className="db-stack">{t('journeyYourAnswer')}<textarea rows={3} maxLength={1000} value={draft} placeholder={t('journeyPlaceholder')} onChange={(e) => setDraft(e.target.value)} /></label>
        <p><small>{t('journeyHistoryDisclosure')}</small></p>
        <div className="db-actions"><button className="db-primary" disabled={busy || !draft.trim()}>{t(busy ? 'loading' : 'send')}</button>
          <button type="button" onClick={() => { setCounts(UNKNOWN); setStage('routine'); }}>{t('journeyUnsure')}</button></div>
      </form>
    </div>}

    {stage === 'estimate' && <div className="db-stack">
      <h2>{t('journeyEstimate')}</h2>
      {notes.length > 0 && <div className="db-notice"><p>{notes.join(' ')}</p></div>}
      {editing && <label className="db-stack">{t('journeyWeeks')}<input type="number" inputMode="numeric" min={0} max={5000} value={weeks ?? ''} onChange={(e) => setWeeks(e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))))} /></label>}
      <table className="db-table"><thead><tr><th>{t('journeyPeriod')}</th><th>{t('journeyAssumption')}</th><th>{t('journeyCount')}</th></tr></thead><tbody>
        {PRAYERS.filter((p) => editing || perWeek[p] !== null).map((p) => {
          const n = historyCounts(weeks, perWeek)[p];
          return <tr key={p}><td>{label ?? '—'} · {prayerNames[p]}</td>
            <td>{editing ? <select aria-label={`${prayerNames[p]} ${t('journeyPerWeek')}`} value={perWeek[p] ?? ''} onChange={(e) => setPerWeek({ ...perWeek, [p]: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">{t('notSure')}</option>{[0, 1, 2, 3, 4, 5, 6, 7].map((v) => <option key={v} value={v}>{v}</option>)}</select>
              : fill('journeyWeeksTimes', { weeks: weeks ?? '?', n: perWeek[p]! })}</td>
            <td><strong>{n?.toLocaleString() ?? t('unknown')}</strong></td></tr>;
        })}
        <tr><td colSpan={2}><strong>{t('confirmedPortion')}</strong></td><td><strong>{knownTotal(historyCounts(weeks, perWeek)).toLocaleString()}</strong></td></tr>
      </tbody></table>
      <p><small>{t('journeyEstimateNote')}</small></p>
      <div className="db-actions">
        <button onClick={() => setEditing(!editing)}>{t(editing ? 'done' : 'journeyEditEstimate')}</button>
        <button onClick={() => { setCounts(UNKNOWN); setStage('routine'); }}>{t('journeyUnsure')}</button>
        <button className="db-primary" onClick={() => { setCounts(historyCounts(weeks, perWeek)); setEditing(false); setStage('routine'); }}>{t('journeyConfirmEstimate')}</button>
      </div>
    </div>}

    {stage === 'routine' && <div className="db-stack">
      <h2>{t('journeyRoutine')}</h2><p>{t('journeyRoutineIntro')}</p>
      <div className="db-actions" role="group">{(['upload', 'type'] as const).map((m) => <button key={m} aria-pressed={mode === m} className={mode === m ? 'db-primary' : ''} onClick={() => setMode(m)}>{t(m === 'upload' ? 'journeyUpload' : 'journeyDescribe')}</button>)}</div>
      {mode === 'upload' ? <>
        <div className="db-notice"><p>{t('journeyImageNotice')}</p></div>
        <input type="file" accept="image/png,image/jpeg,image/webp" aria-label={t('journeyUpload')} onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 15 * 1024 * 1024)) { setError({ category: 'unsupported_media', messageKey: 'error.unsupportedMedia', retryable: false }); return; }
          setError(undefined); setFile(f);
        }} />
        {file && <Redactor key={file.name + file.size} file={file} busy={busy} send={(image) => readRoutine({ image })} />}
      </> : <form className="db-stack" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void readRoutine({ text: typed.trim() }); }}>
        <textarea rows={3} maxLength={1000} value={typed} aria-label={t('journeyDescribe')} placeholder={t('journeyTypedPlaceholder')} onChange={(e) => setTyped(e.target.value)} />
        <button disabled={busy || !typed.trim()}>{t(busy ? 'loading' : 'journeyReadTyped')}</button>
      </form>}

      <h3>{t('journeyBusyTimes')}</h3>
      {rows.map((row, i) => <div key={i} className="db-busy-row">
        <select aria-label={t('journeyDay')} value={row.weekday} onChange={(e) => editRows(rows.map((r, j) => j === i ? { ...r, weekday: Number(e.target.value) } : r))}>
          {days.map((d, j) => <option key={d} value={j + 1}>{d}</option>)}</select>
        <input type="time" aria-label={t('from')} value={row.start} onChange={(e) => editRows(rows.map((r, j) => j === i ? { ...r, start: e.target.value } : r))} />
        <input type="time" aria-label={t('to')} value={row.end} aria-invalid={!validRow(row)} onChange={(e) => editRows(rows.map((r, j) => j === i ? { ...r, end: e.target.value } : r))} />
        <button aria-label={`${t('remove')} ${days[row.weekday - 1]} ${row.start}`} onClick={() => editRows(rows.filter((_, j) => j !== i))}>×</button>
      </div>)}
      <button onClick={() => editRows([...rows, { weekday: 1, start: '08:00', end: '10:00' }])}>＋ {t('journeyAddBusy')}</button>
      {unclear.map((cell) => <div key={cell} className="db-notice"><p><strong>{t('journeyNeedsCheck')}</strong> · {cell}</p>
        <button onClick={() => setUnclear(unclear.filter((c) => c !== cell))}>{t('journeyChecked')}</button></div>)}

      <h3>{t('journeyWindows')}</h3><p><small>{t('journeyWindowsNote')}</small></p>
      {windows.map((w, i) => <div key={i} className="db-busy-row">
        <input type="time" aria-label={t('journeyWindow')} value={w.time} onChange={(e) => setWindows(windows.map((x, j) => j === i ? { ...x, time: e.target.value } : x))} />
        <label><input type="checkbox" checked={w.backup} onChange={(e) => setWindows(windows.map((x, j) => j === i ? { ...x, backup: e.target.checked } : x))} />{t('journeyBackup')}</label>
        <button aria-label={`${t('remove')} ${w.time}`} onClick={() => setWindows(windows.filter((_, j) => j !== i))}>×</button>
      </div>)}
      <button disabled={windows.length >= 6} onClick={() => setWindows([...windows, { time: '21:30', backup: false }])}>＋ {t('journeyAddWindow')}</button>
      <div className="db-count-grid">
        <label className="db-stack">{t('journeyBuffer')}<select value={buffer} onChange={(e) => setBuffer(Number(e.target.value))}>{[0, 10, 15, 30].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
        <label className="db-stack">{t('journeyPace')}<select value={perSession} onChange={(e) => setPerSession(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      </div>

      <h3>{t('journeyWeek')}</h3>
      <div className="db-week" role="group" aria-label={t('journeyWeek')}>{week.map((d) => <button key={d.weekday} aria-pressed={openDay === d.weekday} className={d.conflicts.length ? 'db-week-conflict' : ''}
        onClick={() => setOpenDay(openDay === d.weekday ? undefined : d.weekday)}><strong>{days[d.weekday - 1]}</strong><small>{d.times.length}×</small></button>)}</div>
      {openDay && (() => { const d = week[openDay - 1]; return <div className="db-item db-stack" role="status">
        <strong>{days[openDay - 1]}</strong>
        <p>{d.times.length ? `${d.times.join(', ')} · ${fill('journeyPrayersDay', { n: d.times.length * perSession })}` : t('journeyNoSlots')}</p>
        {d.conflicts.map((c) => <p key={c.time}>{fill('journeyConflict', { time: c.time, start: c.busy.start, end: c.busy.end })}</p>)}
      </div>; })()}

      <h3>{t('journeyCompare')}</h3>
      {total === 0 ? <p>{t('journeyNoTotal')}</p> : finish === null ? <p>{t('journeyZeroSlots')}</p> : <>
        <p>{fill('journeySuggested', { perWeek: perWeekNow, weeks: finish, date: dateIn(finish) })}</p>
        {faster > perSession && <p>{fill('journeyFaster', { perWeek: slots * faster, weeks: weeksToFinish(total, slots * faster)!, date: dateIn(weeksToFinish(total, slots * faster)!) })}
          {' '}<button onClick={() => { setBefore(finish); setPerSession(faster); }}>{t('journeyUseFaster')}</button></p>}
        {before !== undefined && <p role="status">{before === finish ? t('journeyFinishSame') : fill('journeyFinishChanged', { before: before ?? '—', after: finish })}</p>}
      </>}
      {total > 0 && <label className="db-stack">{t('journeyGoal')}<input type="number" inputMode="numeric" min={1} max={120} value={goalMonths} placeholder="6" onChange={(e) => setGoalMonths(e.target.value)} /></label>}
      {goal && (goal.fits
        ? <p>{fill('journeyGoalFits', { perWeek: goal.perWeek, perSession: goal.perSession })} <button onClick={() => setPerSession(goal.perSession)}>{t('journeyUseGoal')}</button></p>
        : <p>{goal.earliestWeeks === null ? fill('journeyGoalNoSlots', { perWeek: goal.perWeek }) : fill('journeyGoalShort', { perWeek: goal.perWeek, shortfall: goal.shortfall, weeks: goal.earliestWeeks, date: dateIn(goal.earliestWeeks) })}</p>)}
      <button className="db-primary" disabled={unclearBlocks(unclear) || !rows.every(validRow) || slots === 0} onClick={() => setStage('apply')}>{t('journeyReview')}</button>
      {unclearBlocks(unclear) && <p><small>{t('journeyResolveFirst')}</small></p>}
    </div>}

    {stage === 'apply' && <div className="db-stack">
      <h2>{t('journeySummary')}</h2>
      {PRAYERS.map((p: PrayerType) => <div key={p} className="db-row db-item"><strong>{prayerNames[p]}</strong><span>{counts[p]?.toLocaleString() ?? t('unknown')}</span></div>)}
      <h3>{t('journeyWeek')}</h3>
      {toScheduleSlots(week, perSession).map((s) => <p key={s.slotId}>{s.fixedTime} · {s.weekdays.map((d) => days[d - 1]).join(', ')} · {fill('journeyPerSession', { n: s.prayersPerSlot })}</p>)}
      <p><small>{t('journeyFixedTimes')}</small></p>
      {existing && <label className="db-notice"><span><input type="checkbox" checked={replaceOk} onChange={(e) => setReplaceOk(e.target.checked)} />{t('journeyReplace')}</span></label>}
      {applyState === 'scheduleFailed' && <div className="db-notice"><p>{t('journeyScheduleFailed')}</p></div>}
      {applyState === 'stale' && <div className="db-notice"><p>{t('journeyStale')}</p></div>}
      <div className="db-actions">
        <button onClick={() => setStage('routine')} disabled={applyState === 'saving'}>{t('back')}</button>
        <button className="db-primary" disabled={applyState === 'saving' || (!!existing && !replaceOk)} onClick={runApply}>
          {t(applyState === 'saving' ? 'saving' : applyState === 'scheduleFailed' ? 'journeyRetrySchedule' : 'journeyApply')}</button>
      </div>
    </div>}

    {stage === 'done' && <div className="db-stack">
      <h2>{t('journeyDone')}</h2><p>{t('journeyDoneNote')}</p>
      {push === 'on' ? <p role="status">{t('journeyPushOn')}</p> : <button onClick={async () => setPush((await reminders.enablePush()).ok ? 'on' : 'failed')}>{t('journeyEnablePush')}</button>}
      {push === 'failed' && <p>{t('journeyPushFailed')}</p>}
      <button className="db-primary" onClick={() => navigate('today')}>{t('journeyGoToday')}</button>
    </div>}
  </Panel>;
}
