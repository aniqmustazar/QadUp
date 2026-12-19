'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { AppError } from '@/lib/contracts/common';
import { PRAYERS, type EstimateEntry, type EstimateIssueCode, type PrayerType } from '@/lib/contracts/qada';
import type { ScheduleSlot } from '@/lib/contracts/schedule';
import { useQada, useReminders } from '@/lib/ports/context';
import { Panel, PortError, prayerNames, useDaybreak, usePortResult } from '@/components/ui/Daybreak';
import { PlanProgress } from '@/components/today/TodayScreen';

type Period = Extract<EstimateEntry, { kind: 'period' }>;
type Mode = 'overview' | 'methods' | 'counts' | 'period' | 'assisted' | 'review' | 'routine';
const weeks = [1, 2, 3, 4, 5, 6, 7];
const defaultPeriod: Period = { kind: 'period', mode: 'approx', from: null, to: null, years: 1, extraDays: 0,
  daysPerYear: 365, prayers: [...PRAYERS], pattern: 'all', weekdays: weeks,
  exclusions: { dates: [], excludedDayCount: 0, prayers: [] } };
const issues = {
  reversed_dates: 'reversedDates', invalid_count: 'invalidCount', exclusion_out_of_range: 'badExclusion',
  overlap_same_type: 'overlap', possible_duplicate_count_and_period: 'duplicate',
} as const satisfies Record<EstimateIssueCode, string>;

function PeriodForm({ initial, save }: { initial: Period; save: (period: Period) => void }) {
  const { t } = useDaybreak();
  const [kind, setKind] = useState(initial.mode);
  const [pattern, setPattern] = useState(initial.pattern);
  return <form onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const number = (name: string) => text(name) === '' ? null : Number(text(name));
    save({ ...initial, mode: kind, from: text('from') || null, to: text('to') || null, years: number('years'), extraDays: number('extraDays'),
      daysPerYear: number('daysPerYear') ?? 365, prayers: data.getAll('prayers') as PrayerType[], pattern,
      weekdays: pattern === 'custom' ? data.getAll('weekdays').map(Number) : pattern === 'weekdays' ? weeks.slice(0, 5) : weeks,
      exclusions: { dates: text('dates').split(',').map((date) => date.trim()).filter(Boolean), excludedDayCount: number('excluded') ?? 0, prayers: [] } });
  }}>
    <div className="db-actions">{(['approx', 'dates'] as const).map((item) =>
      <button type="button" aria-pressed={kind === item} className={kind === item ? 'db-primary' : ''} key={item} onClick={() => setKind(item)}>{t(item)}</button>)}</div>
    {kind === 'approx' ? <div className="db-grid">
      <label className="db-stack">{t('years')}<input name="years" type="number" min={0} step={1} list="year-options" required defaultValue={initial.years ?? 1} />
        <datalist id="year-options">{[1, 2, 3, 5, 10].map((year) => <option value={year} key={year} />)}</datalist></label>
      <label className="db-stack">{t('extraDays')}<input type="number" name="extraDays" min={0} step={1} defaultValue={initial.extraDays ?? 0} /></label>
      <label className="db-stack">{t('daysPerYear')}<input type="number" name="daysPerYear" min={1} step={1} defaultValue={initial.daysPerYear} /></label>
    </div> : <div className="db-grid"><label className="db-stack">{t('from')}<input type="date" name="from" defaultValue={initial.from ?? ''} required /></label>
      <label className="db-stack">{t('to')}<input type="date" name="to" defaultValue={initial.to ?? ''} required /></label></div>}
    <fieldset><legend>{t('pickPrayer')}</legend><div className="db-actions">{PRAYERS.map((prayer) =>
      <label key={prayer}><input type="checkbox" name="prayers" value={prayer} defaultChecked={initial.prayers.includes(prayer)} />{prayerNames[prayer]}</label>)}</div></fieldset>
    <label className="db-stack">{t('pattern')}<select value={pattern} onChange={(event) => setPattern(event.target.value as Period['pattern'])}>
      <option value="all">{t('daily')}</option><option value="weekdays">{t('weekdays')}</option><option value="custom">{t('custom')}</option></select></label>
    {pattern === 'custom' && <fieldset><legend>{t('weekdays')}</legend><div className="db-actions">{weeks.map((day) =>
      <label key={day}><input type="checkbox" name="weekdays" value={day} defaultChecked={initial.weekdays.includes(day)} />{t('dayNames').split('|')[day - 1]}</label>)}</div></fieldset>}
    <label className="db-stack">{t('excludedDays')}<input name="excluded" type="number" min={0} step={1} defaultValue={initial.exclusions.excludedDayCount} /></label>
    {kind === 'dates' && <label className="db-stack">{t('excludedDates')}<input name="dates" placeholder="2026-01-01, 2026-01-02" defaultValue={initial.exclusions.dates.join(', ')} /></label>}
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

export function QadaScreen({ openGuide, start = 'overview', example, estimateEntries }: {
  openGuide: (prayer: PrayerType) => void; start?: 'overview' | 'methods' | 'routine'; example?: string;
  estimateEntries?: () => EstimateEntry[] | undefined;
}) {
  const { t, navigate, refresh } = useDaybreak();
  const qada = useQada();
  const reminders = useReminders();
  const today = usePortResult(qada.loadToday);
  const schedule = usePortResult(reminders.getReminderState).result;
  const plan = today.result?.ok && today.result.value.kind !== 'setup' ? today.result.value.plan : undefined;
  const [mode, setMode] = useState<Mode>(() => example === 'empty-form' ? 'counts' : ['five-years-all', 'five-years-minus-ten', 'leap-range', 'overlap-subuh'].includes(example ?? '') ? 'review' : example === 'assisted-proposal' || example === 'assisted-ilmu-down' ? 'assisted' : start);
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
  const [editing, setEditing] = useState<number>();
  const [baseRevision, setBaseRevision] = useState<number | null>();
  const [description, setDescription] = useState('');
  const [ambiguities, setAmbiguities] = useState<string[]>([]);
  const [needsReview, setNeedsReview] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  const [editNotice, setEditNotice] = useState(false);
  const draftId = useRef<string>(null);
  const draft = { draftId: 'estimate-preview', baseRevision: baseRevision === undefined ? plan?.revision ?? null : baseRevision, entries };
  const result = mode === 'review' ? qada.estimate(draft) : undefined;
  const duplicate = result?.issues.some((issue) => issue.code === 'possible_duplicate_count_and_period');

  function review(updated: EstimateEntry[]) {
    setEntries(updated);
    setAcknowledged(false);
    setError(undefined);
    setMode('review');
  }
  function setCounts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    review([...entries.filter((item) => item.kind !== 'count'), ...PRAYERS.map((prayer) => {
      const value = String(form.get(prayer) ?? '');
      return { kind: 'count' as const, prayer, value: value === '' ? null : Number(value) };
    })]);
  }
  async function parse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const proposal = await qada.parseDescription(description);
    setBusy(false);
    if (!proposal.ok) { setError(proposal.error); return; }
    const counts = PRAYERS.flatMap((prayer) => {
      const value = proposal.value.quickCounts[prayer];
      return value === undefined ? [] : [{ kind: 'count' as const, prayer, value }];
    });
    // TODO(contract): bind the typed period proposal once the parser supplies validated period fields.
    setNeedsReview(proposal.value.periods.length > 0);
    setAmbiguities(proposal.value.ambiguities.map((item) => item.phrase));
    review([...entries.filter((entry) => entry.kind !== 'count' || !counts.some(({ prayer }) => prayer === entry.prayer)), ...counts]);
  }
  async function confirm() {
    setBusy(true);
    setError(undefined);
    draftId.current ??= crypto.randomUUID();
    const saved = await qada.confirmQadaPlan({ ...draft, draftId: draftId.current });
    setBusy(false);
    if (saved.ok) { setBaseRevision(saved.value.revision); refresh(); setMode('overview'); }
    else setError(saved.error);
  }
  async function saveSchedule(slots: ScheduleSlot[]) {
    if (!plan) return;
    setBusy(true);
    setError(undefined);
    const saved = await qada.updateSchedule(slots, plan.revision);
    setBusy(false);
    if (saved.ok) { refresh(); setMode('overview'); }
    else setError(saved.error);
  }
  const enteredCount = (prayer: PrayerType) => entries.find((entry) => entry.kind === 'count' && entry.prayer === prayer);
  return <>
    <div className="db-row"><h1>{t('qada')}</h1>
      {mode === 'overview' ? <button onClick={() => navigate('qada-history')}>{t('history')}</button> :
        <button onClick={() => { setMode('overview'); setError(undefined); }}>{t('back')}</button>}</div>
    {error && <PortError error={error} />}
    {error?.category === 'stale_revision' && <button onClick={async () => {
      const latest = await qada.loadToday();
      if (latest.ok) { setBaseRevision(latest.value.kind === 'setup' ? null : latest.value.plan.revision); setError(undefined); refresh(); }
      else setError(latest.error);
    }}>{t('reloadPlan')}</button>}
    {mode === 'overview' && <div className="db-grid">
      <Panel><span className="db-tag">{t('planner')}</span><h2>{t(plan ? 'makeUpNow' : 'startRemember')}</h2><p>{t('todayNote')}</p>
      <div className="db-actions"><button className="db-primary" disabled={!!plan && !estimateEntries} onClick={() => {
        if (plan) {
          setEditNotice(true);
          setEntries(estimateEntries?.() ?? []);
        }
        setBaseRevision(plan?.revision ?? null); setMode('methods');
      }}>{t(plan ? 'editPlan' : 'createPlan')}</button><button onClick={() => setMode('routine')}>{t('editRoutine')}</button></div>
      <h3>{t('writtenGuide')}</h3><div className="db-actions">{PRAYERS.map((prayer) =>
        <button key={prayer} onClick={() => openGuide(prayer)}>{prayerNames[prayer]}</button>)}</div></Panel>
      {plan && <PlanProgress plan={plan} detailed />}
      {today.result && !today.result.ok && <Panel><PortError error={today.result.error} retry={today.retry} /></Panel>}
    </div>}
    {mode === 'methods' && <Panel><h2>{t('estimateMethod')}</h2><p>{t('profileDisclosure')}</p>{editNotice && <p>{t('editIncludesLogs')}</p>}
      <div className="db-actions"><button onClick={() => setMode('counts')}>{t('quickCounts')}</button><button onClick={() => { setEditing(undefined); setMode('period'); }}>{t('missedPeriod')}</button>
        <button onClick={() => setMode('assisted')}>{t('describe')}</button>
        <button onClick={() => review(PRAYERS.map((prayer) => ({ kind: 'count', prayer, value: null })))}>{t('notSure')}</button></div>
      {entries.length > 0 && <button onClick={() => setMode('review')}>{t('resumeDraft')}</button>}
    </Panel>}
    {mode === 'counts' && <Panel><h2>{t('quickCounts')}</h2><p>{t('countHint')}</p><form onSubmit={setCounts}>
      {PRAYERS.map((prayer) => {
        const entry = enteredCount(prayer);
        return <label key={prayer} className="db-row">{prayerNames[prayer]}<input style={{ maxWidth: '9rem' }} name={prayer} type="number" min={0} max={100000} step={1} placeholder={t('unknown')}
          defaultValue={entry?.kind === 'count' ? entry.value ?? '' : ''} /></label>;
      })}<button className="db-primary">{t('reviewEstimate')}</button></form></Panel>}
    {mode === 'period' && <Panel><h2>{t('missedPeriod')}</h2><PeriodForm initial={entries[editing ?? -1]?.kind === 'period' ? entries[editing as number] as Period : defaultPeriod} save={(period) => {
      if (period.prayers.length === 0 || (period.pattern === 'custom' && period.weekdays.length === 0)) {
        setError({ category: 'validation_failed', messageKey: 'error.validationFailed', retryable: false }); return;
      }
      review(editing === undefined ? [...entries, period] : entries.map((entry, index) => index === editing ? period : entry));
    }} /></Panel>}
    {mode === 'assisted' && <Panel><h2>{t('describe')}</h2><p>{t('assistedDisclosure')}</p><form onSubmit={parse}>
      <textarea aria-label={t('describe')} maxLength={1000} rows={4} required value={description} onChange={(event) => setDescription(event.target.value)} />
      <div className="db-actions"><button className="db-primary" disabled={busy || !description.trim()}>{t(busy ? 'loading' : 'suggestEstimate')}</button>
        <button type="button" onClick={() => { setMode('counts'); setError(undefined); }}>{t('quickCounts')}</button></div></form></Panel>}
    {mode === 'review' && result && <div className="db-grid"><Panel><h2>{t('estimateReview')}</h2>
      <p>{result.eligibleDays} {t('eligibleDays')} · {result.exclusions} {t('excludedDays')}</p>
      {PRAYERS.map((prayer) => <div key={prayer} className="db-row db-item"><strong>{prayerNames[prayer]}</strong><span>{result.perPrayer[prayer].value ?? t('unknown')}</span></div>)}
      <div className="db-row"><strong>{t(result.scope === 'all' ? 'total' : 'confirmedPortion')}</strong><strong className="db-metric">{result.total.toLocaleString()}</strong></div></Panel>
      <Panel><h2>{t('estimateEntries')}</h2>
        {entries.map((entry, index) => entry.kind === 'period' && <div key={index} className="db-row db-item">
          <p>{entry.mode === 'dates' ? `${entry.from} → ${entry.to}` : `${entry.years ?? 0} ${t('years')}`} · {entry.prayers.map((prayer) => prayerNames[prayer]).join(', ')}</p>
          <div className="db-actions"><button onClick={() => { setEditing(index); setMode('period'); }}>{t('edit')}</button><button onClick={() => review(entries.filter((_, item) => item !== index))}>{t('remove')}</button></div>
        </div>)}
        <div className="db-actions"><button onClick={() => { setEditing(undefined); setMode('period'); }}>{t('addPeriod')}</button>
          <button onClick={() => setMode('counts')}>{t('quickCounts')}</button></div>
        {result.issues.map((issue, index) => <div key={index} className="db-notice">
          <p>{t(issues[issue.code])}{issue.prayer ? ` · ${prayerNames[issue.prayer]}` : ''}</p>
          <button onClick={() => {
            if (issue.entryIndex !== undefined && entries[issue.entryIndex]?.kind === 'period') { setEditing(issue.entryIndex); setMode('period'); }
            else setMode('counts');
          }}>{t('edit')}</button>
        </div>)}
        {duplicate && <label><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />{t('duplicateConfirm')}</label>}
        {ambiguities.length > 0 && <div className="db-notice"><p>{t('resolveAmbiguity')} {ambiguities.join(', ')}</p>
          <button onClick={() => setAmbiguities([])}>{t('confirmDetails')}</button></div>}
        {needsReview && <div className="db-notice"><p>{t('manualPeriod')}</p><button onClick={() => { setNeedsReview(false); setEditing(undefined); setMode('period'); }}>{t('addPeriod')}</button></div>}
        <button className="db-primary" disabled={busy || needsReview || ambiguities.length > 0 || (duplicate && !acknowledged) || result.issues.some((issue) => issue.blocking)} onClick={confirm}>{t(busy ? 'saving' : 'confirmPlan')}</button>
      </Panel></div>}
    {mode === 'routine' && <Panel><h2>{t('editRoutine')}</h2>{plan ? <RoutineForm initial={schedule?.ok ? schedule.value.slots : []} busy={busy} save={saveSchedule} /> :
      <div className="db-stack"><p>{t('routineNeedsPlan')}</p><button onClick={() => setMode('methods')}>{t('createPlan')}</button></div>}</Panel>}
  </>;
}
