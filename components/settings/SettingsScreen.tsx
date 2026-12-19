'use client';

import { useState } from 'react';
import { useSettings } from '@/lib/ports/context';
import type { ClearLocalDataResult } from '@/lib/ports';
import { Panel, Sheet, useDaybreak } from '@/components/ui/Daybreak';

export function SettingsScreen() {
  const settings = useSettings();
  const { t, refresh, navigate } = useDaybreak();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ClearLocalDataResult>();
  async function clear() {
    setBusy(true);
    const next = await settings.clearLocalData();
    setResult(next);
    setConfirm(false);
    setBusy(false);
    if (next.local === 'cleared') refresh();
  }
  return <>
    <h1>{t('settings')}</h1>
    <div className="db-grid"><Panel><h2>{t('reminders')}</h2><p>{t('pushDisclosure')}</p>
      <button onClick={() => navigate('reminders')}>{t('reminders')}</button></Panel>
      <Panel><h2>{t('privacy')}</h2><p>{t('profileDisclosure')}</p>
        <button onClick={() => setConfirm(true)}>{t('clearData')}</button>
        {result && <div className="db-notice" role="status"><p>{t(result.local === 'cleared' ? 'localCleared' : 'localFailed')}</p>
          <p>{t(result.push === 'cancelled' ? 'pushCancelled' : result.push === 'pending' ? 'pushPending' : result.push === 'failed' ? 'pushFailed' : 'pushNone')}</p></div>}
      </Panel></div>
    {confirm && <Sheet title={t('clearData')} close={() => { if (!busy) setConfirm(false); }}>
      <p>{t('clearConfirm')}</p><div className="db-actions"><button disabled={busy} onClick={() => setConfirm(false)}>{t('cancel')}</button>
      <button className="db-primary" disabled={busy} onClick={clear}>{t(busy ? 'clearing' : 'clearData')}</button></div>
    </Sheet>}
  </>;
}
