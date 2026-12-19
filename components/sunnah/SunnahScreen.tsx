'use client';

import { useState } from 'react';
import type { AppError, Result } from '@/lib/contracts/common';
import type { SunnahCard, SunnahDayView } from '@/lib/contracts/sunnah';
import { useSunnah } from '@/lib/ports/context';
import { Panel, PortError, Sheet, useDaybreak, usePortResult } from '@/components/ui/Daybreak';
import { SwipeDeck } from './SwipeDeck';

export function SunnahScreen({ source }: { source?: { title: string; url: string } }) {
  const { t, lang } = useDaybreak();
  const sunnah = useSunnah();
  const initial = usePortResult(sunnah.loadDay);
  const [updated, setUpdated] = useState<SunnahDayView>();
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filters, setFilters] = useState({ interests: [] as string[], maxMinutes: null as number | null, freeOnly: false });
  const [canUndo, setCanUndo] = useState(false);
  const [keptCards, setKeptCards] = useState<Record<string, SunnahCard>>({});
  const day = updated ?? (initial.result?.ok ? initial.result.value : undefined);
  const card = day?.deck[day.cursor];
  const list = day?.checklistStarted && !browse;
  const done = Object.values(day?.items ?? {}).filter((item) => item.doneAt).length;
  const total = Object.keys(day?.items ?? {}).length;
  async function action(run: () => Promise<Result<SunnahDayView>>, applied?: (value: SunnahDayView) => void) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const next = await run();
    if (next.ok) { setUpdated(next.value); applied?.(next.value); }
    else setError(next.error);
    setBusy(false);
  }
  async function choose(add: boolean, animation: Promise<unknown> | undefined) {
    if (!card) return;
    await action(async () => {
      const [result] = await Promise.all([add ? sunnah.selectCard(card.cardId) : sunnah.skipCard(card.cardId), animation]);
      return result;
    }, () => {
      if (add) setKeptCards((old) => ({ ...old, [card.cardId]: card }));
      setCanUndo(true);
    });
  }

  return <>
    <div className="db-row"><h1>{t('sunnah')}</h1><button onClick={() => setFilterOpen(true)}>{t('filters')}</button></div>
    {!initial.result && <p role="status">{t('loading')}</p>}
    {initial.result && !initial.result.ok && <PortError error={initial.result.error} retry={initial.retry} />}
    {error && <PortError error={error} />}
    {day && (list ? <Panel>
          <span className="db-tag">{t('checklist')}</span>
          <h2>{done} / {total} {t('done')}</h2><progress className="db-meter" max={total || 1} value={done} aria-label={t('checklist')} />
          {Object.entries(day.items).map(([id, item]) => <div key={id} className="db-row db-item">
            <strong>{(day.deck.find((entry) => entry.cardId === id) ?? keptCards[id])?.action[lang] ?? t('selectedPractice')}</strong>
            <div className="db-actions"><button disabled={busy} onClick={() => action(() => item.doneAt ? sunnah.undoSunnahDone(id) : sunnah.markSunnahDone(id))}>{t(item.doneAt ? 'undo' : 'markDone')}</button>
              {!item.doneAt && <button disabled={busy} onClick={() => action(() => sunnah.removeChecklistItem(id))}>{t('remove')}</button>}</div>
          </div>)}
          <button onClick={() => setBrowse(true)}>{t('addMore')}</button>
      </Panel> : <section className="db-swipe-deck" aria-label={t('dailyDeck')}>
        <div className="db-row db-swipe-summary">
          <div role="status"><strong>{day.selected.length} {t('selected')}</strong>
            <small>{day.effort.knownMinutes} min {day.effort.variableCount > 0 ? `+ ${day.effort.variableCount} ${t('flexible')}` : ''}</small>
          </div>
          <div className="db-actions">
            <button disabled={busy || !canUndo} onClick={() => action(sunnah.undoSelection, () => setCanUndo(false))}>{t('undo')}</button>
            {!day.checklistStarted && <button className="db-primary" disabled={busy || !day.selected.length} onClick={() => action(sunnah.startChecklist, () => setBrowse(false))}>{t('startChecklist')}</button>}
            {day.checklistStarted && <button onClick={() => setBrowse(false)}>{t('checklist')}</button>}
          </div>
        </div>
        {card ? <SwipeDeck card={card} disabled={busy} source={source} choose={choose} /> : <Panel><h2>{t('deckEmpty')}</h2></Panel>}
        {day.shortDeck && <p>{t('shortDeck')}</p>}
      </section>)}
    {filterOpen && <Sheet title={t('filters')} close={() => setFilterOpen(false)}><form onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const next = { interests: data.getAll('interests').map(String), maxMinutes: Number(data.get('minutes')) || null, freeOnly: data.has('free') };
      void action(() => sunnah.setFilters(next), () => { setFilters(next); setFilterOpen(false); setBrowse(true); setCanUndo(false); });
    }}>
      <fieldset><legend>{t('interest')}</legend><div className="db-actions">
        <label><input name="interests" value="reflection" type="checkbox" defaultChecked={filters.interests.includes('reflection')} />{t('reflection')}</label>
        <label><input name="interests" value="kindness" type="checkbox" defaultChecked={filters.interests.includes('kindness')} />{t('kindness')}</label>
      </div></fieldset>
      <label className="db-stack">{t('maxTime')}<input type="number" min={1} name="minutes" defaultValue={filters.maxMinutes ?? ''} /></label>
      <label><input type="checkbox" name="free" defaultChecked={filters.freeOnly} />{t('freeOnly')}</label>
      <button className="db-primary" disabled={busy}>{t('applyFilters')}</button>
    </form></Sheet>}
    {day && day.milestone !== null && !list && <Sheet title={t('checkIn')} close={() => {
      if (day.milestone !== null) void action(() => sunnah.dismissMilestone(day.milestone!));
    }}>
      <p>{day.selected.length} {t('selected')} · {day.effort.knownMinutes} min {day.effort.variableCount > 0 ? `+ ${day.effort.variableCount} ${t('flexible')}` : ''}</p>
      <div className="db-actions"><button disabled={busy} onClick={() => action(() => sunnah.dismissMilestone(day.milestone!))}>{t('keepBrowsing')}</button>
        <button className="db-primary" disabled={busy} onClick={() => action(sunnah.startChecklist, () => setBrowse(false))}>{t('startChecklist')}</button></div>
    </Sheet>}
  </>;
}
