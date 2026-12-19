'use client';

import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/contracts/common';
import { PRAYERS, type PrayerType } from '@/lib/contracts/qada';
import { PortsProvider } from '@/lib/ports/context';
import { createFixturePorts, sampleDay } from '@/dev/fixture-ports';
import { fixtureGuide, fixtureSource, fixturePauseUntil } from '@/dev/fixture-content';
import { AppShell } from '@/components/shell/AppShell';
import { DaybreakContext, type Screen } from '@/components/ui/Daybreak';
import { TodayScreen } from '@/components/today/TodayScreen';
import { QadaGuide, QadaHistory } from '@/components/qada/QadaDetails';
import { QadaScreen } from '@/components/qada/QadaScreen';
import { ReminderScreen } from '@/components/reminders/ReminderScreen';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { SunnahScreen } from '@/components/sunnah/SunnahScreen';
import { TanyaScreen } from '@/components/tanya/TanyaScreen';

export function Preview({ start, scenario, lang: requestedLanguage, latency, failure }: {
  start: Screen; scenario: string; lang?: Lang; latency: number; failure?: string;
}) {
  const initialLanguage = requestedLanguage ?? 'en';
  const [ports] = useState(() => createFixturePorts(scenario, initialLanguage, latency, failure));
  const [lang, setLanguage] = useState<Lang>(initialLanguage);
  const [screen, setScreen] = useState(start);
  const [changed, setChanged] = useState(0);
  const [qadaStart, setQadaStart] = useState<'overview' | 'methods' | 'routine'>(scenario === 'empty-form' ? 'methods' : 'overview');
  const [prayer, setPrayer] = useState<PrayerType>(() => PRAYERS.find((item) => item === scenario) ?? 'subuh');
  const [arrival, setArrival] = useState<'push' | 'prep' | undefined>(scenario === 'from-push' ? 'push' : scenario === 'from-prep' ? 'prep' : undefined);
  useEffect(() => {
    if (!requestedLanguage && navigator.languages.some((language) => /^ms(?:-|$)/i.test(language))) {
      void ports.settings.setLanguage('ms').then((result) => { if (result.ok) setLanguage('ms'); });
    }
  }, [ports, requestedLanguage]);

  const dateLabel = new Intl.DateTimeFormat(lang === 'ms' ? 'ms-MY' : 'en-MY', { timeZone: 'UTC', day: 'numeric', month: 'long', weekday: 'long' }).format(new Date(sampleDay));
  function navigate(next: Screen) {
    setQadaStart('overview');
    setScreen(next);
  }
  function openGuide(next: PrayerType) {
    setPrayer(next);
    setScreen('qada-guide');
  }

  let view;
  switch (screen) {
    case 'today': view = <TodayScreen openGuide={openGuide} dateLabel={dateLabel} arrival={arrival} />; break;
    case 'qada': view = <QadaScreen openGuide={openGuide} start={qadaStart} example={start === 'qada' ? scenario : undefined} estimateEntries={ports.estimateEntries} />; break;
    case 'qada-guide': view = <QadaGuide prayer={prayer} content={fixtureGuide} previewAudio={scenario === 'with-audio'} />; break;
    case 'qada-history': view = <QadaHistory />; break;
    case 'reminders': view = <ReminderScreen pauseUntil={() => fixturePauseUntil} iosHint={scenario === 'ios-safari-tab'} previewArrival={(kind) => { setArrival(kind); setScreen('today'); }}
      editRoutine={() => { setQadaStart('routine'); setScreen('qada'); }} />; break;
    case 'tanya': view = <TanyaScreen startHistory={scenario.startsWith('history-')} embedBlocked={scenario === 'embed-blocked'} initialExchanges={ports.sampleExchange(lang)} />; break;
    case 'sunnah': view = <SunnahScreen source={fixtureSource} />; break;
    case 'settings': view = <SettingsScreen />; break;
  }
  return <PortsProvider value={ports}><DaybreakContext.Provider value={{ lang, screen, navigate, changed, refresh: () => setChanged((value) => value + 1) }}>
    <AppShell scenario={scenario} setLanguage={setLanguage}>{view}</AppShell>
  </DaybreakContext.Provider></PortsProvider>;
}
