'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AppError, Lang } from '@/lib/contracts/common';
import { useSettings } from '@/lib/ports/context';
import { CompletionSheet } from '@/components/qada/CompletionSheet';
import { PortError, useDaybreak, type Screen } from '@/components/ui/Daybreak';
import { navigationIcons } from './navigation-icons';
import './daybreak.css';

function Icon({ name }: { name: keyof typeof navigationIcons }) {
  return <svg className="db-home-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    {navigationIcons[name]}
  </svg>;
}

export function AppShell({ children, scenario, setLanguage, routes }: {
  children: ReactNode; scenario?: string; setLanguage: (lang: Lang) => void; routes?: Record<Screen, string>;
}) {
  const { t, lang, screen, navigate } = useDaybreak();
  const settings = useSettings();
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<AppError>();
  const [busy, setBusy] = useState(false);
  const main = useRef<HTMLElement>(null);
  const previousScreen = useRef(screen);
  useEffect(() => {
    if (previousScreen.current !== screen) {
      previousScreen.current = screen;
      main.current?.focus();
      window.scrollTo(0, 0);
    }
  }, [screen]);
  async function switchLanguage() {
    setBusy(true);
    const next = lang === 'en' ? 'ms' : 'en';
    const result = await settings.setLanguage(next);
    setBusy(false);
    if (result.ok) { setError(undefined); setLanguage(next); }
    else setError(result.error);
  }
  return <div className="daybreak" lang={lang}><div className="db-frame">
    <header className="db-header db-row">
      <Image className="db-brand" src="/daybreak/wordmark.svg" width={125} height={41} alt="QadUp" unoptimized />
      <nav className="db-nav" aria-label={t('primaryNav')}>
        {(['today', 'qada', 'plus', 'tanya', 'sunnah'] as const).map((item) => {
          if (item === 'plus') return <button key={item} className="db-plus" aria-label={t('logPrayer')} onClick={() => setLogging(true)}><Icon name="plus" /></button>;
          const current = screen === item || (item === 'qada' && screen.startsWith('qada-'));
          if (routes) return <Link key={item} href={routes[item]} aria-current={current ? 'page' : undefined}><Icon name={item} />{t(item)}</Link>;
          return <button key={item} aria-current={current ? 'page' : undefined} onClick={() => navigate(item)}><Icon name={item} />{t(item)}</button>;
        })}
      </nav>
      <div className="db-actions">
        <button className="db-round" onClick={switchLanguage} disabled={busy} aria-label={t('switchLanguage')}>{lang === 'en' ? 'BM' : 'EN'}</button>
        {routes ? <Link className="db-round db-settings-link" href={routes.settings} aria-label={t('settings')}><Icon name="settings" /></Link> :
          <button className="db-round" onClick={() => navigate('settings')} aria-label={t('settings')}><Icon name="settings" /></button>}
      </div>
    </header>
    {scenario !== undefined && <p className="db-banner">FIXTURE PREVIEW · {scenario}</p>}
    {error && <PortError error={error} retry={switchLanguage} />}
    <main ref={main} tabIndex={-1}>{children}</main>
    {logging && <CompletionSheet source="logPrayer" close={() => setLogging(false)} />}
  </div></div>;
}
