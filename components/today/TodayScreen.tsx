'use client';

import { useState, type CSSProperties } from 'react';
import { PRAYERS, type PrayerType, type QadaPlanSummary } from '@/lib/contracts/qada';
import { currentPrayer } from '@/lib/qada/progress';
import { useQada, useSunnah } from '@/lib/ports/context';
import { SuggestionCard } from '@/components/qada/SuggestionCard';
import { CompletionSheet } from '@/components/qada/CompletionSheet';
import { Icon } from '@/components/shell/navigation-icons';
import { Panel, PortError, prayerNames, rakaat, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

const inPlan = (plan: QadaPlanSummary, prayer: PrayerType) => (plan.targets[prayer].value ?? 0) > 0;

export function PlanProgress({ plan, detailed = false, onMenu }: { plan: QadaPlanSummary; detailed?: boolean; onMenu?: () => void }) {
  const { t, lang, navigate } = useDaybreak();
  const known = PRAYERS.filter((prayer) => plan.targets[prayer].status === 'confirmed');
  const total = known.reduce((sum, prayer) => sum + (plan.targets[prayer].value ?? 0), 0);
  const completed = known.reduce((sum, prayer) => sum + plan.activeCount[prayer], 0);
  const left = known.reduce((sum, prayer) => sum + (plan.remaining[prayer] ?? 0), 0);
  const allLogged = PRAYERS.reduce((sum, prayer) => sum + plan.activeCount[prayer], 0);
  const percent = total > 0 ? Math.min(100, Math.round((total - left) / total * 100)) : 100;
  return <Panel>
    <div className="db-row"><h2>{t('progress')}</h2>{!detailed && <button onClick={() => navigate('qada')}>{t('details')} ›</button>}
      {onMenu && <button className="db-round" aria-label={t('planActions')} aria-haspopup="dialog" onClick={onMenu}><Icon name="more" /></button>}</div>
    {known.length === 0 ? <p>{t('allUnknown')} · {allLogged} {t('logged')}</p> : <>
      <div className="db-row">
        <span className="db-dial" style={{ '--completion': percent } as CSSProperties}>{percent}%</span>
        <div className="db-stack" style={{ flex: 1 }}><div className="db-row">
          <strong className="db-metric">{completed} / {total}</strong><small>{left} {t('left')}</small>
        </div><progress className="db-meter" aria-label={t('progress')} value={percent} max={100} /></div>
      </div>
      {plan.partial && <span className="db-tag">{t('confirmedPortion')}</span>}
    </>}
    {detailed && PRAYERS.filter((prayer) => inPlan(plan, prayer)).map((prayer) => <div className="db-row db-item" key={prayer}>
      <strong>{prayerNames[prayer]}</strong><span>{plan.remaining[prayer]} {t('left')}</span>
    </div>)}
    {detailed && PRAYERS.some((prayer) => !inPlan(plan, prayer)) && <p className="db-muted">
      {t('notInPlanList').replace('{prayers}', PRAYERS.filter((prayer) => !inPlan(plan, prayer)).map((prayer) => prayerNames[prayer]).join(', '))}</p>}
    {plan.forecast.kind === 'date' && <p>{t('estimatedFinish')} {new Intl.DateTimeFormat(lang === 'ms' ? 'ms-MY' : 'en-MY', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(plan.forecast.finishDate))}</p>}
    {plan.forecast.kind === 'pace' && <p>{plan.forecast.scheduledDays} {t('scheduledDays')}</p>}
  </Panel>;
}

export function TodayScreen({ openGuide, dateLabel, arrival, reminderPreview = true }: {
  openGuide: (prayer: PrayerType) => void; dateLabel: string; arrival?: 'push' | 'prep'; reminderPreview?: boolean;
}) {
  const { t, navigate } = useDaybreak();
  const qada = useQada();
  const sunnah = useSunnah();
  const { result, retry } = usePortResult(qada.loadToday);
  const day = usePortResult(sunnah.loadDay).result;
  const [logging, setLogging] = useState(false);
  const state = result?.ok ? result.value : undefined;
  const prayer = state?.kind === 'active' && 'prayer' in state.next ? state.next.prayer : undefined;
  const reminder = state?.kind === 'active' ? state.reminder : null;
  const arrivalMessages = {
    push: reminderPreview ? 'pushArrival' : 'pushArrivalLive',
    prep: reminderPreview ? 'prepArrival' : 'prepArrivalLive',
  } as const;

  return <>
    <div><p>{dateLabel}</p><h1>{t('today')}</h1></div>
    {arrival && <div className="db-notice" role="status">{t(arrivalMessages[arrival])}</div>}
    {!result && <p role="status">{t('loading')}</p>}
    {result && !result.ok && <Panel><PortError error={result.error} retry={retry} /></Panel>}
    {state && <div className="db-grid">
      <Panel className="db-hero">
        <span className="db-tag">{t(state.kind === 'setup' ? 'welcome' : state.kind === 'targetReached' ? 'progress' : 'nextQada')}</span>
        <div className="db-hero-title">
          <h2>{prayer ? prayerNames[prayer] : t(state.kind === 'setup' ? 'startRemember' :
            state.kind === 'targetReached' ? state.unknownPrayers.length ? 'confirmedReached' : 'targetReached' : 'chooseNext')}</h2>
          <p>{prayer ? `${rakaat[prayer]} ${t('rakaat')}` : state.kind === 'targetReached' && state.unknownPrayers.length
            ? t('notInPlanList').replace('{prayers}', state.unknownPrayers.map((item) => prayerNames[item]).join(', ')) : t('todayNote')}</p>
          {(() => {
            // Same prayer as "Next qada"; without one, the prayer of the hour.
            const guide = prayer ?? state.currentPrayer ?? currentPrayer(null, new Date());
            return <a href={`/qada/guide/${guide}`} onClick={(event) => { event.preventDefault(); openGuide(guide); }}>
              {t('learnGuide').replace('{prayer}', prayerNames[guide])}</a>;
          })()}
        </div>
        <button className="db-primary" onClick={() => state.kind === 'active' ? setLogging(true) : navigate('qada')}>
          {t(state.kind === 'active' ? 'logPrayer' : state.kind === 'setup' ? 'createPlan' : 'details')} →
        </button>
      </Panel>
      <div className="db-stack">
        {reminder && <Panel><div className="db-row"><div><h3>{t('nextReminder')}</h3><p>{reminder.suspended ? t('suspended') : `${reminder.localDate} · ${reminder.localTime}`}</p></div>
          <button onClick={() => navigate('reminders')}>{t('details')} ›</button></div></Panel>}
        {state.kind !== 'setup' && <PlanProgress plan={state.plan} />}
        {state.kind !== 'setup' && <SuggestionCard plan={state.plan} current={state.currentPrayer} />}
        {day?.ok && day.value.checklistStarted && <Panel><h2>{t('sunnah')}</h2>
          <p>{Object.values(day.value.items).filter((item) => item.doneAt).length} / {Object.keys(day.value.items).length} {t('done')}</p>
          <button onClick={() => navigate('sunnah')}>{t('checklist')}</button></Panel>}
      </div>
    </div>}
    {logging && <CompletionSheet source="logPrayer" close={() => setLogging(false)} />}
  </>;
}
