'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AppError } from '@/lib/contracts/common';
import { PRAYERS, type EstimateEntry, type EstimateIssueCode, type PrayerType } from '@/lib/contracts/qada';
import type { ScheduleSlot } from '@/lib/contracts/schedule';
import { MAX_COUNT } from '@/lib/qada/estimate';
import { useQada, useReminders } from '@/lib/ports/context';
import { Panel, PortError, Sheet, prayerNames, useDaybreak, usePortResult } from '@/components/ui/Daybreak';
import { PlanProgress } from '@/components/today/TodayScreen';
import { CompletionSheet } from './CompletionSheet';
import { SuggestionCard } from './SuggestionCard';

type Period = Extract<EstimateEntry, { kind: 'period' }>;
type Counts = Record<PrayerType, number | null>;
type Mode = 'overview' | 'methods' | 'counts' | 'period' | 'assisted' | 'review' | 'routine';
const weeks = [1, 2, 3, 4, 5, 6, 7];
const defaultPeriod: Period = { kind: 'period', mode: 'approx', from: null, to: null, years: 1, extraDays: 0,
  daysPerYear: 365, prayers: [...PRAYERS], pattern: 'all', weekdays: weeks,
  exclusions: { dates: [], excludedDayCount: 0, prayers: [] } };
const issues = {
  reversed_dates: 'reversedDates', invalid_count: 'invalidCount', exclusion_out_of_range: 'badExclusion',
  overlap_same_type: 'overlap', possible_duplicate_count_and_period: 'duplicate',
} as const satisfies Record<EstimateIssueCode, string>;
const OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 50, 100, 200, 365, 500, 1000];
const allUnknown = (): Counts => ({ subuh: null, zohor: null, asar: null, maghrib: null, isyak: null });
const chips = ['chip1', 'chip2', 'chip3'] as const;

function CountSelect({ prayer, initial }: { prayer: PrayerType; initial: number | null }) {
  const { t } = useDaybreak();
  const [choice, setChoice] = useState(initial === null ? 'unknown' : OPTIONS.includes(initial) ? String(initial) : 'other');
  return <label className="db-stack db-count"><strong>{prayerNames[prayer]}</strong>
    <select name={prayer} value={choice} onChange={(event) => setChoice(event.target.value)}>
      {OPTIONS.map((n) => <option key={n} value={n}>{n.toLocaleString()}</option>)}
      <option value="unknown">{t('notSure')}</option><option value="other">{t('otherCount')}</option>
    </select>
    {choice === 'other' && <input name={`${prayer}-other`} aria-label={`${prayerNames[prayer]}: ${t('otherCount')}`} type="number" inputMode="numeric"
      min={0} max={MAX_COUNT} step={1} required autoFocus defaultValue={initial ?? ''} />}
  </label>;
}

// Haid/nifas days are subtracted, never added: those prayers are not made up.
function WomenDays() {
  const { t } = useDaybreak();
  return <details><summary>{t('womenDays')}</summary><div className="db-stack"><p><small>{t('haidNote')}</small></p>
    <div className="db-count-grid"><label className="db-stack">{t('haidPerMonth')}<input name="haid" type="number" inputMode="numeric" min={0} max={15} step={1} defaultValue={0} /></label>
      <label className="db-stack">{t('nifasDays')}<input name="nifas" type="number" inputMode="numeric" min={0} max={MAX_COUNT} step={1} defaultValue={0} /></label></div></div></details>;
}

const lastDay = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

function PeriodForm({ save }: { save: (period: Period) => void }) {
  const { t } = useDaybreak();
  const [preset, setPreset] = useState<'baligh' | 'range'>('baligh');
  return <form onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const num = (name: string) => Number(data.get(name) ?? 0) || 0;
    const prayers = data.getAll('prayers') as PrayerType[];
    if (preset === 'baligh') {
      const years = num('until') - num('baligh');
      save({ ...defaultPeriod, prayers, years, exclusions: { ...defaultPeriod.exclusions, excludedDayCount: Math.round(years * 12 * num('haid')) + num('nifas') } });
    } else {
      const from = String(data.get('from')), to = String(data.get('to'));
      const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
      save({ ...defaultPeriod, mode: 'dates', years: null, extraDays: null, from: `${from}-01`, to: lastDay(to), prayers,
        exclusions: { ...defaultPeriod.exclusions, excludedDayCount: Math.round(Math.max(months, 0) * num('haid')) + num('nifas') } });
    }
  }}>
    <div className="db-actions" role="group">{(['baligh', 'range'] as const).map((item) =>
      <button type="button" aria-pressed={preset === item} className={preset === item ? 'db-primary' : ''} key={item} onClick={() => setPreset(item)}>{t(item === 'baligh' ? 'presetBaligh' : 'presetRange')}</button>)}</div>
    {preset === 'baligh' ? <div className="db-count-grid">
      <label className="db-stack">{t('balighAge')}<input name="baligh" type="number" inputMode="numeric" min={7} max={20} step={1} required defaultValue={15} /></label>
      <label className="db-stack">{t('untilAge')}<input name="until" type="number" inputMode="numeric" min={8} max={100} step={1} required /></label>
    </div> : <div className="db-count-grid">
      <label className="db-stack">{t('from')}<input type="month" name="from" placeholder="2015-01" pattern="\d{4}-\d{2}" required /></label>
      <label className="db-stack">{t('to')}<input type="month" name="to" placeholder="2017-12" pattern="\d{4}-\d{2}" required /></label></div>}
    <fieldset><legend>{t('prayersMissed')}</legend><div className="db-actions">{PRAYERS.map((prayer) =>
      <label key={prayer}><input type="checkbox" name="prayers" value={prayer} defaultChecked />{prayerNames[prayer]}</label>)}</div></fieldset>
    <WomenDays />
    <button className="db-primary">{t('reviewEstimate')}</button>
  </form>;
}

function RoutineForm({ initial, save, busy }: { initial: ScheduleSlot[]; save: (slots: ScheduleSlot[]) => void; busy: boolean }) {
  const { t } = useDaybreak();
  const newSlot = (slotId: string): ScheduleSlot => ({ slotId, kind: 'fixed', fixedTime: '20:30', weekdays: weeks, prayersPerSlot: 1, active: true });
  const [slots, setSlots] = useState(initial.length ? initial : [newSlot('slot-1')]);
  const patch = (id: string, change: Partial<ScheduleSlot>) => setSlots((all) => all.map((slot) => slot.slotId === id ? { ...slot, ...change } : slot));
  return <form onSubmit={(event) => { event.preventDefault(); save(slots); }}>
    {slots.map((slot) => <fieldset key={slot.slotId} className="db-item">
      <div className="db-actions"><label className="db-stack">{t('routineType')}<select value={slot.kind} onChange={(event) => {
        const kind = event.target.value as ScheduleSlot['kind'];
        patch(slot.slotId, { kind, fixedTime: slot.fixedTime ?? '20:30', anchor: slot.anchor ?? 'maghrib', offsetMinutes: kind === 'prep' ? -15 : 20 });
      }}><option value="fixed">{t('fixed')}</option><option value="anchored">{t('anchored')}</option><option value="prep">{t('prep')}</option></select></label>
      {slot.kind === 'fixed' ? <label className="db-stack">{t('fixedTime')}<input type="time" value={slot.fixedTime ?? '20:30'} required onChange={(event) => patch(slot.slotId, { fixedTime: event.target.value })} /></label> :
        <><label className="db-stack">{t('anchor')}<select value={slot.anchor ?? 'maghrib'} onChange={(event) => patch(slot.slotId, { anchor: event.target.value as PrayerType })}>
          {PRAYERS.map((prayer) => <option key={prayer} value={prayer}>{prayerNames[prayer]}</option>)}</select></label>
          <label className="db-stack">{t('offset')}<input type="number" min={slot.kind === 'prep' ? -120 : 0} max={slot.kind === 'prep' ? -1 : 240} value={slot.offsetMinutes ?? (slot.kind === 'prep' ? -15 : 20)}
            onChange={(event) => patch(slot.slotId, { offsetMinutes: event.target.valueAsNumber })} required /></label></>}
      <label className="db-stack">{t('perSlot')}<input type="number" min={1} step={1} required value={slot.prayersPerSlot}
        onChange={(event) => patch(slot.slotId, { prayersPerSlot: event.target.valueAsNumber })} /></label></div>
      <div className="db-actions">{weeks.map((day) => <label key={day}><input type="checkbox" checked={slot.weekdays.includes(day)} onChange={(event) =>
        patch(slot.slotId, { weekdays: event.target.checked ? [...slot.weekdays, day] : slot.weekdays.filter((item) => item !== day) })} />{t('dayNames').split('|')[day - 1]}</label>)}</div>
      <div className="db-actions"><label><input type="checkbox" checked={slot.active} onChange={(event) => patch(slot.slotId, { active: event.target.checked })} />{t('routineEnabled')}</label>
        <button type="button" onClick={() => setSlots((all) => all.filter((item) => item.slotId !== slot.slotId))}>{t('remove')}</button></div>
    </fieldset>)}
    <div className="db-actions"><button type="button" disabled={slots.length >= 10} onClick={() => setSlots((all) => [...all, newSlot(crypto.randomUUID())])}>{t('addSlot')}</button>
      <button className="db-primary" disabled={busy || slots.some((slot) => slot.weekdays.length === 0)}>{t(busy ? 'saving' : 'save')}</button></div>
  </form>;
}

export function QadaScreen({ openGuide, start = 'overview', example }: {
  openGuide: (prayer: PrayerType) => void; start?: 'overview' | 'methods' | 'routine'; example?: string;
}) {
  const { t, navigate, refresh } = useDaybreak();
  const qada = useQada();
  const reminders = useReminders();
  const today = usePortResult(qada.loadToday);
  const schedule = usePortResult(reminders.getReminderState).result;
  const state = today.result?.ok ? today.result.value : undefined;
  const plan = state && state.kind !== 'setup' ? state.plan : undefined;
  const [mode, setMode] = useState<Mode>(() => example === 'empty-form' ? 'counts' : ['five-years-all', 'five-years-minus-ten', 'leap-range', 'overlap-subuh'].includes(example ?? '') ? 'review' : example === 'assisted-proposal' || example === 'assisted-ai-down' ? 'assisted' : start);
  const [entries, setEntries] = useState<EstimateEntry[]>(() => {
    if (example === 'overlap-subuh') {
      const dated: Period = { ...defaultPeriod, mode: 'dates', from: '2026-12-01', to: '2026-12-14', prayers: ['subuh'] };
      return [dated, { ...dated, from: '2026-12-08', to: '2026-12-20' }];
    }
    if (example === 'leap-range') return [{ ...defaultPeriod, mode: 'dates', from: '2024-02-28', to: '2024-03-01', prayers: ['subuh'] }];
    if (example === 'five-years-all' || example === 'five-years-minus-ten') return [{
      ...defaultPeriod, years: 5, exclusions: { ...defaultPeriod.exclusions, excludedDayCount: example === 'five-years-minus-ten' ? 10 : 0 },
    }];
    return [];
  });
  const [initialCounts, setInitialCounts] = useState<Counts>(allUnknown);
  const [baseRevision, setBaseRevision] = useState<number | null>();
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<string[]>([]);
  const [parsed, setParsed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const parsing = useRef<AbortController>(null);
  useEffect(() => () => parsing.current?.abort(), []); // leaving the screen cancels the request
  const [sheet, setSheet] = useState<'log' | 'menu' | 'restart' | 'delete'>();
  const draftId = useRef<string>(null);
  const draft = { draftId: 'estimate-preview', baseRevision: baseRevision === undefined ? plan?.revision ?? null : baseRevision, entries };
  const result = mode === 'review' ? qada.estimate(draft) : undefined;
  const duplicate = result?.issues.some((issue) => issue.code === 'possible_duplicate_count_and_period');

  function go(next: Mode) { setError(undefined); setMode(next); }
  function review(updated: EstimateEntry[]) { setEntries(updated); setAcknowledged(false); go('review'); }
  function openCounts(counts: Counts) { setInitialCounts(counts); go('counts'); }
  function setCounts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (prayer: PrayerType) => {
      const choice = String(form.get(prayer));
      return choice === 'unknown' ? null : Number(choice === 'other' ? form.get(`${prayer}-other`) : choice);
    };
    review([...entries.filter((item) => item.kind !== 'count'), ...PRAYERS.map((prayer) => ({ kind: 'count' as const, prayer, value: read(prayer) }))]);
  }
  async function parse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (parsing.current) return;
    const controller = parsing.current = new AbortController();
    setBusy(true);
    setError(undefined);
    const hint = setTimeout(() => setSlow(true), 6000);
    const proposal = await qada.parseDescription(description, controller.signal);
    clearTimeout(hint);
    parsing.current = null;
    setBusy(false);
    setSlow(false);
    if (controller.signal.aborted) return; // cancelled: the text stays for editing
    if (!proposal.ok) { setError(proposal.error); return; }
    // The server validated each period's shape; fill the fields the estimator needs, then show plain counts to edit.
    const periods = (proposal.value.periods as Omit<Period, 'kind' | 'daysPerYear' | 'exclusions'>[]).map((p): Period => ({
      ...defaultPeriod, ...p, weekdays: p.pattern === 'custom' ? p.weekdays : weeks }));
    const counts = PRAYERS.flatMap((prayer) => proposal.value.quickCounts[prayer] === undefined ? [] : [{ kind: 'count' as const, prayer, value: proposal.value.quickCounts[prayer]! }]);
    const estimated = qada.estimate({ draftId: 'parsed', baseRevision: null, entries: [...periods, ...counts] }).perPrayer;
    setEntries([]);
    setParsed(true);
    setQuestions(proposal.value.ambiguities.map((item) => item.question));
    openCounts(Object.fromEntries(PRAYERS.map((p) => [p, estimated[p].value])) as Counts);
  }
  async function confirm() {
    setBusy(true);
    setError(undefined);
    draftId.current ??= crypto.randomUUID();
    const saved = await qada.confirmQadaPlan({ ...draft, draftId: draftId.current });
    setBusy(false);
    if (saved.ok) { draftId.current = null; setBaseRevision(saved.value.revision); setEntries([]); refresh(); go('overview'); }
    else setError(saved.error);
  }
  async function act(run: () => Promise<{ ok: boolean; error?: AppError }>) {
    setBusy(true);
    setError(undefined);
    const outcome = await run();
    setBusy(false);
    setSheet(undefined);
    if (outcome.ok) { setBaseRevision(undefined); refresh(); } else setError(outcome.error);
  }
  async function saveSchedule(slots: ScheduleSlot[]) {
    if (!plan) return;
    setBusy(true);
    setError(undefined);
    const saved = await qada.updateSchedule(slots, plan.revision);
    setBusy(false);
    if (saved.ok) { refresh(); go('overview'); }
    else setError(saved.error);
  }
  const guides = <><h2>{t('writtenGuide')}</h2><div className="db-actions">{PRAYERS.map((prayer) =>
    <button key={prayer} onClick={() => openGuide(prayer)}>{prayerNames[prayer]}</button>)}</div></>;
  return <>
    <div className="db-row"><h1>{t('qada')}</h1>
      {mode === 'overview' ? <button onClick={() => navigate('qada-history')}>{t('history')}</button> :
        <button onClick={() => go(editing || mode === 'methods' || mode === 'routine' ? 'overview' : 'methods')}>{t('back')}</button>}</div>
    {error && <PortError error={error} />}
    {error?.category === 'stale_revision' && <button onClick={async () => {
      const latest = await qada.loadToday();
      if (latest.ok) { setBaseRevision(latest.value.kind === 'setup' ? null : latest.value.plan.revision); setError(undefined); refresh(); }
      else setError(latest.error);
    }}>{t('reloadPlan')}</button>}
    {mode === 'overview' && (plan ? <div className="db-grid">
      <div className="db-stack"><PlanProgress plan={plan} detailed onMenu={() => setSheet('menu')} />
        <button className="db-primary" onClick={() => setSheet('log')}>{t('logPrayer')}</button>
        <SuggestionCard plan={plan} current={state?.currentPrayer} /></div>
      <Panel>{guides}</Panel>
    </div> : <div className="db-grid">
      <Panel><span className="db-tag">{t('planner')}</span><h2>{t('startRemember')}</h2><p>{t('todayNote')}</p>
        <button className="db-primary" onClick={() => { setEditing(false); setBaseRevision(null); go('methods'); }}>{t('createPlan')}</button>{guides}</Panel>
      {today.result && !today.result.ok && <Panel><PortError error={today.result.error} retry={today.retry} /></Panel>}
    </div>)}
    {mode === 'methods' && <Panel><h2>{t('estimateMethod')}</h2>
      <div className="db-stack">
        <button className="db-method" onClick={() => { setParsed(false); setQuestions([]); openCounts(allUnknown()); }}><strong>{t('quickCounts')}</strong><small>{t('quickCountsHint')}</small></button>
        <button className="db-method" onClick={() => go('period')}><strong>{t('missedPeriod')}</strong><small>{t('missedPeriodHint')}</small></button>
        <button className="db-method" onClick={() => go('assisted')}><strong>{t('describe')}</strong><small>{t('describeHint')}</small></button>
      </div>
      {entries.length > 0 && <button onClick={() => go('review')}>{t('resumeDraft')}</button>}
      <p><small>{t('profileDisclosure')}</small></p>
    </Panel>}
    {mode === 'counts' && <Panel><h2>{t(parsed ? 'checkCounts' : editing ? 'editCounts' : 'quickCounts')}</h2>
      <p>{t(parsed ? 'parsedHint' : 'countHint')}</p>{editing && <p><small>{t('editIncludesLogs')}</small></p>}
      {questions.length > 0 && <div className="db-notice"><ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul></div>}
      <form onSubmit={setCounts}><div className="db-count-grid">
        {PRAYERS.map((prayer) => <CountSelect key={prayer} prayer={prayer} initial={initialCounts[prayer]} />)}
      </div><button className="db-primary">{t('reviewEstimate')}</button></form></Panel>}
    {mode === 'period' && <Panel><h2>{t('missedPeriod')}</h2><PeriodForm save={(period) => {
      if (period.prayers.length === 0) { setError({ category: 'validation_failed', messageKey: 'error.validationFailed', retryable: false }); return; }
      review([...entries, period]);
    }} /></Panel>}
    {mode === 'assisted' && <Panel><h2>{t('describe')}</h2><form onSubmit={parse}>
      <textarea aria-label={t('describe')} maxLength={1000} rows={4} required readOnly={busy} value={description} placeholder={t('describePlaceholder')} onChange={(event) => setDescription(event.target.value)} />
      {!busy && <div className="db-actions">{chips.map((chip) => <button type="button" className="db-chip" key={chip} onClick={() => setDescription(t(chip))}>{t(chip)}</button>)}</div>}
      <p><small>{t('assistedDisclosure')}</small></p>
      {busy ? <div className="db-notice" role="status"><p>{t(slow ? 'parseSlow' : 'parsing')}</p>
        <div className="db-actions"><button type="button" onClick={() => parsing.current?.abort()}>{t('cancel')}</button>
          {slow && <button type="button" onClick={() => { parsing.current?.abort(); openCounts(allUnknown()); }}>{t('fillManually')}</button>}</div></div>
        : <button className="db-primary" disabled={!description.trim()}>{t('suggestEstimate')}</button>}
      {error && !busy && <button type="button" onClick={() => { setParsed(false); setQuestions([]); openCounts(allUnknown()); }}>{t('fillManually')}</button>}
    </form></Panel>}
    {mode === 'review' && result && <div className="db-grid"><Panel><h2>{t('estimateReview')}</h2>
      {result.eligibleDays > 0 && <p>{result.eligibleDays.toLocaleString()} {t('eligibleDays')} · {result.exclusions.toLocaleString()} {t('excludedDays')}</p>}
      {PRAYERS.map((prayer) => <div key={prayer} className="db-row db-item"><strong>{prayerNames[prayer]}</strong><span>{result.perPrayer[prayer].value?.toLocaleString() ?? t('notInPlan')}</span></div>)}
      <div className="db-row"><strong>{t(result.scope === 'all' ? 'total' : 'confirmedPortion')}</strong><strong className="db-metric">{result.total.toLocaleString()}</strong></div></Panel>
      <Panel>
        {entries.map((entry, index) => entry.kind === 'period' && <div key={index} className="db-row db-item">
          <p>{entry.mode === 'dates' ? `${entry.from} → ${entry.to}` : `${entry.years ?? 0} ${t('years')}`} · {entry.prayers.map((prayer) => prayerNames[prayer]).join(', ')}</p>
          <button onClick={() => review(entries.filter((_, item) => item !== index))}>{t('remove')}</button>
        </div>)}
        {result.issues.map((issue, index) => <div key={index} className="db-notice">
          <p>{t(issues[issue.code])}{issue.prayer ? ` · ${prayerNames[issue.prayer]}` : ''}</p>
        </div>)}
        {duplicate && <label><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />{t('duplicateConfirm')}</label>}
        <button className="db-primary" disabled={busy || (duplicate && !acknowledged) || result.issues.some((issue) => issue.blocking)} onClick={confirm}>{t(busy ? 'saving' : 'confirmPlan')}</button>
        {!editing && <button onClick={() => go('methods')}>{t('addMore')}</button>}
      </Panel></div>}
    {mode === 'routine' && <Panel><h2>{t('editRoutine')}</h2>{plan ? <RoutineForm initial={schedule?.ok ? schedule.value.slots : []} busy={busy} save={saveSchedule} /> :
      <div className="db-stack"><p>{t('routineNeedsPlan')}</p><button onClick={() => go('methods')}>{t('createPlan')}</button></div>}</Panel>}
    {sheet === 'log' && <CompletionSheet source="logPrayer" close={() => setSheet(undefined)} />}
    {sheet === 'menu' && plan && <Sheet title={t('planActions')} close={() => setSheet(undefined)}>
      <div className="db-stack">
        <button onClick={() => { setSheet(undefined); setEditing(true); setEntries([]); setParsed(false); setQuestions([]); setBaseRevision(plan.revision);
          openCounts(Object.fromEntries(PRAYERS.map((p) => [p, plan.targets[p].value])) as Counts); }}>{t('editCounts')}</button>
        <button onClick={() => { setSheet(undefined); go('routine'); }}>{t('editRoutine')}</button>
        <button onClick={() => setSheet('restart')}>{t('restart')}</button>
        <button className="db-danger" onClick={() => setSheet('delete')}>{t('deletePlan')}</button>
      </div></Sheet>}
    {sheet === 'restart' && <Sheet title={t('restartTitle')} close={() => { if (!busy) setSheet(undefined); }}>
      <p>{t('restartBody')}</p><div className="db-sheet-actions"><button disabled={busy} onClick={() => setSheet(undefined)}>{t('cancel')}</button>
        <button className="db-primary" disabled={busy} onClick={() => act(qada.restartPlan)}>{t('restart')}</button></div></Sheet>}
    {sheet === 'delete' && <Sheet title={t('deleteTitle')} close={() => { if (!busy) setSheet(undefined); }}>
      <p>{t('deleteBody')}</p><div className="db-sheet-actions"><button disabled={busy} onClick={() => setSheet(undefined)}>{t('cancel')}</button>
        <button className="db-danger" disabled={busy} onClick={() => act(qada.deletePlan)}>{t('delete')}</button></div></Sheet>}
  </>;
}
