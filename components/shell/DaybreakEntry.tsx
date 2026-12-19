'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TIME_ZONE, dayNumber, fromDayNumber, localDate } from '@/lib/clock';
import type { Lang } from '@/lib/contracts/common';
import type { EstimateEntry, PrayerType } from '@/lib/contracts/qada';
import { useSettings } from '@/lib/ports/context';
import { QadaGuide, QadaHistory, type GuideContent } from '@/components/qada/QadaDetails';
import { QadaScreen } from '@/components/qada/QadaScreen';
import { ReminderScreen } from '@/components/reminders/ReminderScreen';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { SunnahScreen } from '@/components/sunnah/SunnahScreen';
import { TanyaScreen } from '@/components/tanya/TanyaScreen';
import { TodayScreen } from '@/components/today/TodayScreen';
import { DaybreakContext, type Screen } from '@/components/ui/Daybreak';
import { AppShell } from './AppShell';

const routes = {
  today: '/today', qada: '/qada', 'qada-guide': '/qada/guide/subuh', 'qada-history': '/qada/history',
  reminders: '/reminders', tanya: '/tanya', sunnah: '/sunnah', settings: '/settings',
} satisfies Record<Screen, string>;

type Entry =
  | { screen: 'today'; arrival?: 'push' | 'prep'; reminderPreview?: boolean }
  | { screen: 'qada'; start?: 'overview' | 'methods' | 'routine'; entries?: EstimateEntry[] }
  | { screen: 'qada-guide'; prayer: PrayerType; content?: GuideContent }
  | { screen: 'tanya'; reportAddress?: string }
  | { screen: 'qada-history' | 'reminders' | 'sunnah' | 'settings' };

export function DaybreakEntry(entry: Entry) {
  const router = useRouter();
  const settings = useSettings();
  const [lang, setLanguage] = useState<Lang>('en');
  const [now, setNow] = useState<Date>();
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    let active = true;
    void settings.getLanguage().then((language) => {
      if (active) {
        setLanguage(language);
        setNow(new Date());
      }
    });
    return () => { active = false; };
  }, [settings]);

  const navigate = (screen: Screen) => router.push(routes[screen]);
  const openGuide = (prayer: PrayerType) => router.push(`/qada/guide/${prayer}`);
  const dateLabel = now ? new Intl.DateTimeFormat(lang === 'ms' ? 'ms-MY' : 'en-MY', {
    day: 'numeric', month: 'long', weekday: 'long', timeZone: TIME_ZONE,
  }).format(now) : '';
  let view;
  switch (entry.screen) {
    case 'today':
      view = <TodayScreen openGuide={openGuide} dateLabel={dateLabel} arrival={entry.arrival} reminderPreview={entry.reminderPreview ?? false} />;
      break;
    case 'qada':
      view = <QadaScreen key={entry.start} start={entry.start} openGuide={openGuide}
        estimateEntries={entry.entries ? () => entry.entries : undefined} />;
      break;
    case 'qada-guide': view = <QadaGuide prayer={entry.prayer} content={entry.content} />; break;
    case 'qada-history': view = <QadaHistory />; break;
    case 'reminders':
      view = <ReminderScreen iosHint={false} pauseUntil={() => {
        const tomorrow = fromDayNumber(dayNumber(localDate(new Date())) + 1);
        return new Date(`${tomorrow}T00:00:00+08:00`).toISOString();
      }} editRoutine={() => router.push('/qada?view=routine')}
      previewArrival={(kind) => router.push(`/today?src=preview${kind === 'prep' ? '&ctx=prep' : ''}`)} />;
      break;
    case 'tanya': view = <TanyaScreen reportAddress={entry.reportAddress} />; break;
    case 'sunnah': view = <SunnahScreen />; break;
    case 'settings': view = <SettingsScreen />; break;
  }
  return <DaybreakContext.Provider value={{ lang, screen: entry.screen, navigate, changed, refresh: () => setChanged((value) => value + 1) }}>
    <AppShell setLanguage={setLanguage} routes={routes}>{view}</AppShell>
  </DaybreakContext.Provider>;
}
